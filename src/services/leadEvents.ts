import crypto from 'node:crypto'
import mongoose from 'mongoose'

import { tenant } from '../config/tenant.config.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { logger } from './instances.js'
import { findPersonIdByEmail } from './suresend.js'

/**
 * Lead events: one feed and signed webhooks that any tool can subscribe to
 * (Ruuster parity: 14 lead.* webhook kinds + /events). Until now FHF lead
 * activity went only to SureSend.
 *
 *   emitLeadEvent()  saves the event in `lead_events` (kept 90 days; the
 *                    feed reads it) and queues one delivery per webhook
 *                    subscribed to its kind.
 *   Deliveries:      POST JSON, signed X-FHF-Signature: t=<unix>,v1=<hex>
 *                    where v1 = HMAC-SHA256(secret, `${t}.${body}`).
 *                    Retried after 1m, 5m, 30m, 2h, 6h, 12h, then marked failed.
 *                    Every delivered event carries the lead's SureSend id
 *                    (data.lead.crmPersonId) when SureSend knows the email.
 *                    A webhook with no success for 24 hours is paused
 *                    (disabledReason); turning it back on clears that.
 *
 * Emitting never throws: a lead's request must not fail over a webhook.
 */

export const LEAD_EVENT_KINDS = [
  'lead.created',
  'lead.property_view',
  'lead.favorite',
  'lead.saved_search_created',
  'lead.saved_search_updated',
  'lead.search',
  'lead.email_open',
  'lead.email_click',
  'lead.tour_request',
  'lead.contact_agent',
  'lead.login',
  'lead.share',
  'lead.email_status_changed',
  'lead.home_value_request',
  'lead.repeat_view',
  'lead.tag_applied',
  'lead.tag_removed',
] as const
export type LeadEventKind = (typeof LEAD_EVENT_KINDS)[number]

/** Kinds that fire on most page loads; off unless a webhook picks them. */
export const HIGH_VOLUME_KINDS: LeadEventKind[] = ['lead.search', 'lead.property_view']

/** Ruuster-style activity names used in leadActivity.ts → feed kind. */
export function kindForActivity(ruusterEvent: string): LeadEventKind | null {
  const map: Record<string, LeadEventKind> = {
    'lead.alert_auto_unsubscribed': 'lead.email_status_changed',
    'lead.alert_unsubscribed': 'lead.email_status_changed',
    'lead.home_value_created': 'lead.home_value_request',
  }
  if (map[ruusterEvent]) return map[ruusterEvent]!
  return (LEAD_EVENT_KINDS as readonly string[]).includes(ruusterEvent) ? (ruusterEvent as LeadEventKind) : null
}

/** Website form type → feed kind (null = not a lead event). */
export function kindForForm(formType: string | undefined): LeadEventKind | null {
  if (!formType) return 'lead.contact_agent'
  if (formType === 'registration') return 'lead.created'
  if (formType === 'tour_request') return 'lead.tour_request'
  if (formType === 'estimate') return 'lead.home_value_request'
  if (formType === 'notification') return null
  return 'lead.contact_agent'
}

export type LeadEventProperty = { mlsNumber?: string; address?: string; price?: number; url?: string }

export type LeadEvent = {
  id: string
  kind: LeadEventKind | 'webhook.test'
  occurredAt: string
  apiVersion: 'v1'
  site: string
  data: {
    lead?: { email: string; name?: string; phone?: string; siteUserId?: string; crmPersonId?: string }
    property?: LeadEventProperty
    [key: string]: unknown
  }
}

type StoredEvent = LeadEvent & { _id?: mongoose.Types.ObjectId; createdAt: Date }

export type LeadWebhook = {
  id: string
  name: string
  url: string
  kinds: string[]
  secret: string
  active: boolean
  createdBy: string
  createdAt: Date
  lastDeliveryAt?: Date
  lastStatus?: string
  lastSuccessAt?: Date
  lastFailureAt?: Date
  lastError?: string
  /** Set when FHF turned the webhook off after a day of failed deliveries. */
  disabledReason?: string
}

type Delivery = {
  id: string
  webhookId: string
  eventId: string
  kind: string
  body: string
  status: 'pending' | 'delivered' | 'failed'
  attempts: number
  nextAttemptAt: Date
  lastError?: string
  responseStatus?: number
  createdAt: Date
  deliveredAt?: Date
}

const EVENTS = 'lead_events'
const WEBHOOKS = 'lead_webhooks'
const DELIVERIES = 'lead_webhook_deliveries'
/** About 21 hours of retries, then the delivery is marked failed. */
export const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 3600_000, 6 * 3600_000, 12 * 3600_000]

function db(): mongoose.mongo.Db {
  const d = mongoose.connection.db
  if (!d) throw new Error('Database not connected')
  return d
}
const events = () => db().collection<StoredEvent>(EVENTS)
const hooks = () => db().collection<LeadWebhook>(WEBHOOKS)
const deliveries = () => db().collection<Delivery>(DELIVERIES)

let indexesReady = false
async function ensureIndexes(): Promise<void> {
  if (indexesReady) return
  await events().createIndex({ id: 1 }, { unique: true })
  await events().createIndex({ kind: 1, _id: 1 })
  await events().createIndex({ 'data.lead.email': 1, _id: -1 })
  await events().createIndex({ createdAt: 1 }, { expireAfterSeconds: 90 * 24 * 3600 })
  await hooks().createIndex({ id: 1 }, { unique: true })
  await deliveries().createIndex({ id: 1 }, { unique: true })
  await deliveries().createIndex({ status: 1, nextAttemptAt: 1 })
  await deliveries().createIndex({ webhookId: 1, createdAt: -1 })
  await deliveries().createIndex({ createdAt: 1 }, { expireAfterSeconds: 30 * 24 * 3600 })
  indexesReady = true
}

// ── Signing (pure, tested) ───────────────────────────────────────────────────

export function signBody(secret: string, body: string, unixSeconds: number): string {
  const v1 = crypto.createHmac('sha256', secret).update(`${unixSeconds}.${body}`).digest('hex')
  return `t=${unixSeconds},v1=${v1}`
}

export function verifySignature(secret: string, body: string, header: string, nowSeconds: number, toleranceSec = 300): boolean {
  const parts = Object.fromEntries(header.split(',').map((p) => p.split('=') as [string, string]))
  const t = Number(parts['t'])
  if (!Number.isFinite(t) || Math.abs(nowSeconds - t) > toleranceSec || !parts['v1']) return false
  const expected = signBody(secret, body, t).split('v1=')[1]!
  return expected.length === parts['v1'].length && crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(parts['v1']))
}

/** https only, and never a private or local address (admins type these URLs). */
export function isAllowedWebhookUrl(raw: string): boolean {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return false
  }
  if (url.protocol !== 'https:' || url.username || url.password) return false
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return false
  if (/^(10|127|0)\./.test(host) || /^192\.168\./.test(host) || /^169\.254\./.test(host)) return false
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return false
  if (host.includes(':')) return false // raw IPv6
  return host.includes('.')
}

/** Next retry time after `attempts` failed tries, or null when out of retries. */
export function nextRetryAt(attempts: number, now: Date): Date | null {
  const delay = RETRY_DELAYS_MS[attempts - 1]
  return delay === undefined ? null : new Date(now.getTime() + delay)
}

// ── Emit ─────────────────────────────────────────────────────────────────────

const newId = (prefix: string) => `${prefix}_${crypto.randomBytes(10).toString('hex')}`

async function leadIdentity(email: string): Promise<NonNullable<LeadEvent['data']['lead']>> {
  const normalized = email.trim().toLowerCase()
  const user = await SiteUserModel.findOne({ email: normalized }).select('name phone').lean().catch(() => null)
  return {
    email: normalized,
    ...(user?.name ? { name: user.name } : {}),
    ...(user?.phone ? { phone: user.phone } : {}),
    ...(user?._id ? { siteUserId: String(user._id) } : {}),
  }
}

function compact<T extends Record<string, unknown>>(obj: T): T {
  for (const key of Object.keys(obj)) if (obj[key] === undefined || obj[key] === '') delete obj[key]
  return obj
}

/** Save one lead event and queue it for subscribed webhooks. Never throws. */
export async function emitLeadEvent(input: {
  kind: LeadEventKind
  email: string
  property?: LeadEventProperty
  data?: Record<string, unknown>
  /** Override the lead's name/phone (form leads that have no site account). */
  lead?: { name?: string; phone?: string }
}): Promise<void> {
  try {
    if (!input.email?.trim()) return
    await ensureIndexes()
    const lead = await leadIdentity(input.email)
    if (input.lead?.name) lead.name = input.lead.name
    if (input.lead?.phone) lead.phone = input.lead.phone
    const event: StoredEvent = {
      id: newId('evt'),
      kind: input.kind,
      occurredAt: new Date().toISOString(),
      apiVersion: 'v1',
      site: tenant.brand.domain,
      data: {
        ...(input.data ? compact({ ...input.data }) : {}),
        lead,
        ...(input.property ? { property: compact({ ...input.property }) } : {}),
      },
      createdAt: new Date(),
    }
    await events().insertOne(event)
    await queueDeliveries(event)
  } catch (err) {
    logger.warn({ err, data: { kind: input.kind } }, '[leadEvents] emit failed')
  }
}

function publicEvent(e: StoredEvent): LeadEvent {
  return { id: e.id, kind: e.kind, occurredAt: e.occurredAt, apiVersion: 'v1', site: e.site, data: e.data }
}

/** SureSend person ids by email, cached an hour (only looked up when a webhook wants the event). */
const crmIdCache = new Map<string, { at: number; id: string | null }>()

async function crmPersonIdFor(email: string): Promise<string | null> {
  const hit = crmIdCache.get(email)
  if (hit && Date.now() - hit.at < 3600_000) return hit.id
  const id = await findPersonIdByEmail(email).catch(() => null)
  crmIdCache.set(email, { at: Date.now(), id })
  return id
}

async function queueDeliveries(event: StoredEvent): Promise<void> {
  const subs = await hooks().find({ active: true, kinds: event.kind }).toArray()
  if (!subs.length) return
  const lead = event.data.lead
  if (lead && !lead.crmPersonId) {
    const fromData = typeof event.data['crmPersonId'] === 'string' ? (event.data['crmPersonId'] as string) : null
    const id = fromData || (await crmPersonIdFor(lead.email))
    if (id) {
      lead.crmPersonId = id
      await events().updateOne({ id: event.id }, { $set: { 'data.lead.crmPersonId': id } })
    }
  }
  const body = JSON.stringify(publicEvent(event))
  const now = new Date()
  await deliveries().insertMany(
    subs.map((s) => ({
      id: newId('dlv'),
      webhookId: s.id,
      eventId: event.id,
      kind: event.kind,
      body,
      status: 'pending' as const,
      attempts: 0,
      nextAttemptAt: now,
      createdAt: now,
    })),
  )
  void processPendingDeliveries().catch(() => undefined)
}

// ── Deliver ──────────────────────────────────────────────────────────────────

async function attempt(d: Delivery, hook: LeadWebhook): Promise<void> {
  const now = new Date()
  let ok = false
  let responseStatus: number | undefined
  let lastError: string | undefined
  try {
    const res = await fetch(hook.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'FHF-Webhooks/1.0',
        'X-FHF-Event-Id': d.eventId,
        'X-FHF-Event-Kind': d.kind,
        'X-FHF-Delivery-Id': d.id,
        'X-FHF-Signature': signBody(hook.secret, d.body, Math.floor(now.getTime() / 1000)),
      },
      body: d.body,
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    })
    responseStatus = res.status
    ok = res.status >= 200 && res.status < 300
    if (!ok) lastError = `HTTP ${res.status}`
  } catch (err) {
    lastError = err instanceof Error ? err.message.slice(0, 200) : 'request failed'
  }
  const attempts = d.attempts + 1
  if (ok) {
    await deliveries().updateOne(
      { id: d.id },
      { $set: { status: 'delivered', attempts, deliveredAt: now, responseStatus }, $unset: { lastError: '' } },
    )
  } else {
    const retry = nextRetryAt(attempts, now)
    await deliveries().updateOne(
      { id: d.id },
      {
        $set: {
          status: retry ? 'pending' : 'failed',
          attempts,
          nextAttemptAt: retry ?? now,
          ...(lastError ? { lastError } : {}),
          ...(responseStatus ? { responseStatus } : {}),
        },
      },
    )
  }
  if (ok) {
    await hooks().updateOne(
      { id: hook.id },
      { $set: { lastDeliveryAt: now, lastStatus: 'ok', lastSuccessAt: now } },
    )
    return
  }
  await hooks().updateOne(
    { id: hook.id },
    { $set: { lastDeliveryAt: now, lastStatus: lastError || 'failed', lastFailureAt: now, lastError: lastError || 'failed' } },
  )
  if (shouldAutoDisable(hook.lastSuccessAt ?? hook.createdAt, now) && d.kind !== 'webhook.test') {
    await hooks().updateOne(
      { id: hook.id, active: true },
      { $set: { active: false, disabledReason: `No successful delivery in 24 hours (last error: ${lastError || 'failed'})` } },
    )
    logger.warn({ data: { webhookId: hook.id } }, '[leadEvents] webhook auto-disabled after 24h of failures')
  }
}

/** Ruuster parity: a webhook that has failed for a full day is paused. */
export function shouldAutoDisable(lastGoodAt: Date, now: Date): boolean {
  return now.getTime() - new Date(lastGoodAt).getTime() > 24 * 3600_000
}

let running = false

/** Send every due delivery (the in-process cron runs this each minute). */
export async function processPendingDeliveries(): Promise<{ sent: number }> {
  if (running) return { sent: 0 }
  running = true
  let sent = 0
  try {
    await ensureIndexes()
    for (let guard = 0; guard < 500; guard++) {
      const d = await deliveries().findOneAndUpdate(
        { status: 'pending', nextAttemptAt: { $lte: new Date() } },
        // Push the claim forward so a crash mid-send retries later, not twice now.
        { $set: { nextAttemptAt: new Date(Date.now() + 5 * 60_000) } },
        { sort: { nextAttemptAt: 1 }, returnDocument: 'before' },
      )
      if (!d) break
      const hook = await hooks().findOne({ id: d.webhookId })
      if (!hook || !hook.active) {
        await deliveries().updateOne({ id: d.id }, { $set: { status: 'failed', lastError: 'webhook removed or paused' } })
        continue
      }
      await attempt(d, hook)
      sent++
    }
  } finally {
    running = false
  }
  return { sent }
}

// ── Admin: subscriptions ─────────────────────────────────────────────────────

export class LeadWebhookError extends Error {
  status = 400
}

function cleanKinds(kinds: unknown): string[] {
  const list = Array.isArray(kinds) ? kinds.map(String) : []
  const valid = list.filter((k) => (LEAD_EVENT_KINDS as readonly string[]).includes(k))
  if (!valid.length) throw new LeadWebhookError('Pick at least one event')
  return Array.from(new Set(valid))
}

/** The secret is returned in full only when the webhook is created. */
function listView(h: LeadWebhook): Omit<LeadWebhook, 'secret'> & { secretHint: string } {
  const { secret, ...rest } = h as LeadWebhook & { _id?: unknown }
  delete (rest as { _id?: unknown })._id
  return { ...rest, secretHint: `${secret.slice(0, 10)}…` }
}

/** Each webhook with its last-24-hour health: delivered, failed, waiting to retry. */
export async function listWebhooks() {
  await ensureIndexes()
  const rows = await hooks().find({}).sort({ createdAt: -1 }).toArray()
  const since = new Date(Date.now() - 24 * 3600_000)
  const health = await deliveries()
    .aggregate<{ _id: { w: string; s: string }; n: number }>([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: { w: '$webhookId', s: '$status' }, n: { $sum: 1 } } },
    ])
    .toArray()
  return rows.map((h) => {
    const n = (s: string) => health.find((x) => x._id.w === h.id && x._id.s === s)?.n ?? 0
    return { ...listView(h), last24h: { delivered: n('delivered'), failed: n('failed'), retrying: n('pending') } }
  })
}

export async function createWebhook(input: { name?: string; url?: string; kinds?: unknown }, createdBy: string) {
  const url = String(input.url || '').trim()
  if (!isAllowedWebhookUrl(url)) throw new LeadWebhookError('Use a public https:// URL')
  await ensureIndexes()
  const hook: LeadWebhook = {
    id: newId('whk'),
    name: String(input.name || '').trim().slice(0, 80) || new URL(url).hostname,
    url,
    kinds: cleanKinds(input.kinds),
    secret: `whsec_${crypto.randomBytes(24).toString('hex')}`,
    active: true,
    createdBy,
    createdAt: new Date(),
  }
  await hooks().insertOne({ ...hook })
  return { ...listView(hook), secret: hook.secret }
}

export async function updateWebhook(id: string, input: { name?: string; url?: string; kinds?: unknown; active?: unknown }) {
  const set: Partial<LeadWebhook> = {}
  if (input.url !== undefined) {
    const url = String(input.url).trim()
    if (!isAllowedWebhookUrl(url)) throw new LeadWebhookError('Use a public https:// URL')
    set.url = url
  }
  if (input.name !== undefined) set.name = String(input.name).trim().slice(0, 80)
  if (input.kinds !== undefined) set.kinds = cleanKinds(input.kinds)
  const unset: Record<string, ''> = {}
  if (input.active !== undefined) {
    set.active = input.active === true
    if (set.active) unset['disabledReason'] = ''
  }
  const r = await hooks().findOneAndUpdate(
    { id },
    { $set: set, ...(Object.keys(unset).length ? { $unset: unset } : {}) },
    { returnDocument: 'after' },
  )
  if (!r) throw new LeadWebhookError('No such webhook')
  return listView(r)
}

/** New signing secret, shown once. The old one stops working at once. */
export async function rotateWebhookSecret(id: string) {
  const secret = `whsec_${crypto.randomBytes(24).toString('hex')}`
  const r = await hooks().findOneAndUpdate({ id }, { $set: { secret } }, { returnDocument: 'after' })
  if (!r) throw new LeadWebhookError('No such webhook')
  return { ...listView(r), secret }
}

export async function deleteWebhook(id: string): Promise<void> {
  await hooks().deleteOne({ id })
}

/** Send a webhook.test event to one webhook right now. */
export async function testWebhook(id: string) {
  await ensureIndexes()
  const hook = await hooks().findOne({ id })
  if (!hook) throw new LeadWebhookError('No such webhook')
  const event: LeadEvent = {
    id: newId('evt'),
    kind: 'webhook.test',
    occurredAt: new Date().toISOString(),
    apiVersion: 'v1',
    site: tenant.brand.domain,
    data: { message: `Hello from ${tenant.brand.siteName}`, webhookId: hook.id },
  }
  const d: Delivery = {
    id: newId('dlv'),
    webhookId: hook.id,
    eventId: event.id,
    kind: event.kind,
    body: JSON.stringify(event),
    status: 'pending',
    attempts: RETRY_DELAYS_MS.length, // a test is tried once, never retried
    nextAttemptAt: new Date(),
    createdAt: new Date(),
  }
  await deliveries().insertOne({ ...d })
  await attempt(d, hook)
  const after = await deliveries().findOne({ id: d.id })
  return { delivered: after?.status === 'delivered', responseStatus: after?.responseStatus ?? null, error: after?.lastError ?? null }
}

export async function listDeliveries(webhookId: string, limit = 50) {
  const rows = await deliveries()
    .find({ webhookId })
    .project({ body: 0, _id: 0 })
    .sort({ createdAt: -1 })
    .limit(Math.min(200, limit))
    .toArray()
  return rows
}

// ── Feed ─────────────────────────────────────────────────────────────────────

/**
 * Events oldest first after `cursor` (an event id from a previous page), so a
 * tool can poll and never miss one. Without a cursor: starts at `since`
 * (ISO time), default 24 hours ago.
 */
/** One lead's events, newest first (MCP lead_story). */
export async function recentLeadEventsFor(email: string, limit = 25): Promise<LeadEvent[]> {
  await ensureIndexes()
  const rows = await events()
    .find({ 'data.lead.email': email.trim().toLowerCase() })
    .sort({ _id: -1 })
    .limit(Math.min(200, Math.max(1, Math.round(limit))))
    .toArray()
  return rows.map(publicEvent)
}

/**
 * Newest events first since a date (MCP hot_leads, listing engagement), at most `max`.
 * `truncated` is true when older events in the window were left out.
 */
export async function newestLeadEvents(input: {
  since: Date
  kinds?: string[]
  mlsNumber?: string
  max: number
}): Promise<{ events: LeadEvent[]; truncated: boolean }> {
  await ensureIndexes()
  const max = Math.min(5000, Math.max(1, Math.round(input.max)))
  const filter: mongoose.mongo.Filter<StoredEvent> = {
    _id: { $gte: mongoose.Types.ObjectId.createFromTime(Math.floor(input.since.getTime() / 1000)) },
  }
  const kinds = (input.kinds || []).filter(Boolean)
  if (kinds.length) filter.kind = { $in: kinds as LeadEventKind[] }
  if (input.mlsNumber) filter['data.property.mlsNumber'] = input.mlsNumber
  const rows = await events().find(filter).sort({ _id: -1 }).limit(max + 1).toArray()
  return { events: rows.slice(0, max).map(publicEvent), truncated: rows.length > max }
}

export async function listLeadEvents(input: {
  cursor?: string
  since?: string
  kinds?: string[]
  email?: string
  limit?: number
}): Promise<{ events: LeadEvent[]; nextCursor: string | null }> {
  await ensureIndexes()
  const limit = Math.min(500, Math.max(1, Math.round(Number(input.limit) || 100)))
  const filter: mongoose.mongo.Filter<StoredEvent> = {}
  if (input.cursor) {
    const at = await events().findOne({ id: input.cursor }, { projection: { _id: 1 } })
    if (!at) throw new LeadWebhookError('Unknown cursor (events are kept 90 days)')
    filter._id = { $gt: at._id }
  } else {
    const since = input.since ? new Date(input.since) : new Date(Date.now() - 24 * 3600_000)
    if (Number.isNaN(since.getTime())) throw new LeadWebhookError('since must be an ISO date')
    filter._id = { $gte: mongoose.Types.ObjectId.createFromTime(Math.floor(since.getTime() / 1000)) }
  }
  const kinds = (input.kinds || []).filter(Boolean)
  if (kinds.length) filter.kind = { $in: kinds as LeadEventKind[] }
  if (input.email) filter['data.lead.email'] = input.email.trim().toLowerCase()
  const rows = await events().find(filter).sort({ _id: 1 }).limit(limit).toArray()
  const last = rows[rows.length - 1]
  return {
    events: rows.map(publicEvent),
    nextCursor: last ? last.id : input.cursor ?? null,
  }
}
