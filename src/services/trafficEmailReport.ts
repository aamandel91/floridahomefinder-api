import mongoose from 'mongoose'

import { AnalyticsEventModel } from '../models/AnalyticsEvent.js'
import { etMidnight, FORM_LOG_COLLECTION } from './adminStatsReport.js'
import { ALERT_EMAIL_LOG_COLLECTION } from './alertEmailLog.js'
import { EMAIL_SEND_LOG_COLLECTION } from './emailSendLog.js'
import { AI_ASSISTANT_PATTERN, AI_ASSISTANT_SOURCE } from './aiTraffic.js'

/**
 * Traffic by source + real human email opens, in one report (Ruuster parity:
 * /traffic + /emails/stats).
 *
 * Traffic: every pageview carries the visit's source (organic, ppc, social,
 * email, referral, direct, other; first touch in that browser tab). Sessions
 * = distinct visit ids.
 *
 * Email: SendGrid's Event Webhook sends processed/delivered/open events into
 * `sendgrid_events`. An open marked sg_machine_open (Apple Mail Privacy
 * Protection loads every image) is not a human open. Clicks are the ones the
 * site recorded when the page actually loaded in a browser (scanners that
 * only fetch a link don't count). Before SendGrid sends events, the report
 * falls back to FHF's own send log and pixel opens, and says so.
 */

export const SENDGRID_EVENTS_COLLECTION = 'sendgrid_events'
export const EMAIL_CLICK_LOG_COLLECTION = 'email_click_log'

type SgStored = {
  eventId: string
  event: string
  email: string
  messageId: string
  machineOpen?: boolean
  at: Date
}

function db(): mongoose.mongo.Db {
  const d = mongoose.connection.db
  if (!d) throw new Error('Database not connected')
  return d
}

// ── Write side ───────────────────────────────────────────────────────────────

let sgIndexes = false
const STORED_EVENTS = new Set(['processed', 'delivered', 'open', 'click', 'bounce', 'dropped', 'spamreport', 'unsubscribe'])

/** SendGrid x-message-id → the sg_message_id prefix in events ("abc.filter0001..." → "abc"). */
export function baseMessageId(sgMessageId: unknown): string {
  return String(sgMessageId || '').split('.')[0] || ''
}

/** Pure: the row we keep for one SendGrid event, or null to skip it. */
export function toStoredEvent(e: Record<string, unknown>): SgStored | null {
  const event = String(e['event'] || '')
  const email = String(e['email'] || '').trim().toLowerCase()
  if (!STORED_EVENTS.has(event) || !email) return null
  const ts = Number(e['timestamp'])
  return {
    eventId: String(e['sg_event_id'] || `${baseMessageId(e['sg_message_id'])}:${event}:${ts}`),
    event,
    email,
    messageId: baseMessageId(e['sg_message_id']),
    ...(event === 'open' ? { machineOpen: e['sg_machine_open'] === true } : {}),
    at: Number.isFinite(ts) && ts > 0 ? new Date(ts * 1000) : new Date(),
  }
}

/** Save the events of one SendGrid webhook post (duplicates are ignored). */
export async function storeSendgridEvents(rows: Record<string, unknown>[]): Promise<number> {
  const docs = rows.map(toStoredEvent).filter((d): d is SgStored => !!d)
  if (!docs.length) return 0
  const col = db().collection<SgStored>(SENDGRID_EVENTS_COLLECTION)
  if (!sgIndexes) {
    await col.createIndex({ eventId: 1 }, { unique: true })
    await col.createIndex({ event: 1, at: 1 })
    await col.createIndex({ at: 1 }, { expireAfterSeconds: 400 * 24 * 3600 })
    sgIndexes = true
  }
  try {
    const r = await col.insertMany(docs, { ordered: false })
    return r.insertedCount
  } catch (err) {
    const inserted = (err as { insertedCount?: number; result?: { insertedCount?: number } })
    return inserted.insertedCount ?? inserted.result?.insertedCount ?? 0
  }
}

let clickIndexes = false

/** One row per email click the site saw load in a browser (a human click). */
export async function logEmailClick(input: { email: string; campaign?: string }): Promise<void> {
  const col = db().collection(EMAIL_CLICK_LOG_COLLECTION)
  if (!clickIndexes) {
    await col.createIndex({ at: 1 }, { expireAfterSeconds: 400 * 24 * 3600 })
    clickIndexes = true
  }
  await col.insertOne({ email: input.email.trim().toLowerCase(), campaign: input.campaign || '', at: new Date() })
}

// ── Report ───────────────────────────────────────────────────────────────────

export type Range = { from: Date; to: Date; fromDay: string; toDay: string }

/** YYYY-MM-DD days (Eastern), `to` excluded; default the last 7 full days. */
export function reportRange(from?: string, to?: string, now = new Date()): Range {
  const day = /^\d{4}-\d{2}-\d{2}$/
  const fmt = (d: Date) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
  const today = fmt(now)
  const toDay = to && day.test(to) ? to : today
  const parse = (s: string) => {
    const [y, m, d] = s.split('-').map(Number)
    return { y: y!, m: m!, d: d! }
  }
  let fromDay = from && day.test(from) ? from : ''
  if (!fromDay) {
    const t = parse(toDay)
    fromDay = new Date(Date.UTC(t.y, t.m - 1, t.d - 7)).toISOString().slice(0, 10)
  }
  if (fromDay >= toDay) throw new Error('from must be before to')
  return { from: etMidnight(parse(fromDay)), to: etMidnight(parse(toDay)), fromDay, toDay }
}

export const TRAFFIC_SOURCES = ['organic', 'ppc', AI_ASSISTANT_SOURCE, 'social', 'email', 'referral', 'direct', 'other', 'unknown'] as const

export type TrafficRow = { source: string; sessions: number; pageviews: number; leads: number }
export type EmailStats = {
  basis: 'sendgrid' | 'fhf_logs'
  sent: number
  delivered: number | null
  uniqueRecipients: number
  opened: number
  openedHuman: number | null
  machineOpens: number | null
  openRateHuman: number | null
  clicked: number
  clickRate: number | null
}

export type TrafficEmailReport = {
  range: { from: string; to: string; tz: 'America/New_York' }
  traffic: {
    totals: { sessions: number; pageviews: number; leads: number }
    bySource: TrafficRow[]
    topCampaigns: { campaign: string; source: string; sessions: number }[]
    topReferrers: { host: string; sessions: number }[]
  }
  email: EmailStats
  notes: string[]
}

const rate = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 10000) / 10000 : null)

/**
 * A pageview's source, with visits from an AI assistant (by referring site or
 * utm_source) pulled out of referral / other / direct into their own row.
 */
const pageviewSourceExpr = {
  $cond: [
    {
      $or: [
        { $regexMatch: { input: { $toLower: { $ifNull: ['$metadata.referrerHost', ''] } }, regex: AI_ASSISTANT_PATTERN } },
        { $regexMatch: { input: { $toLower: { $ifNull: ['$metadata.utmSource', ''] } }, regex: AI_ASSISTANT_PATTERN } },
      ],
    },
    AI_ASSISTANT_SOURCE,
    { $ifNull: ['$metadata.source', 'unknown'] },
  ],
}

async function trafficPart(r: Range) {
  const match = { type: 'pageview', createdAt: { $gte: r.from, $lt: r.to } }
  const [bySession, forms, campaigns, referrers] = await Promise.all([
    AnalyticsEventModel.aggregate<{ _id: string; sessions: number; pageviews: number }>([
      { $match: match },
      { $group: { _id: { s: '$sessionId', src: pageviewSourceExpr }, n: { $sum: 1 } } },
      { $group: { _id: '$_id.src', sessions: { $sum: 1 }, pageviews: { $sum: '$n' } } },
    ]),
    db()
      .collection(FORM_LOG_COLLECTION)
      .aggregate<{ _id: string; n: number }>([
        { $match: { at: { $gte: r.from, $lt: r.to } } },
        { $group: { _id: { $ifNull: ['$source', 'unknown'] }, n: { $sum: 1 } } },
      ])
      .toArray(),
    AnalyticsEventModel.aggregate<{ _id: { c: string; src: string }; sessions: number }>([
      { $match: { ...match, 'metadata.utmCampaign': { $nin: [null, ''] } } },
      { $group: { _id: { s: '$sessionId', c: '$metadata.utmCampaign', src: '$metadata.source' } } },
      { $group: { _id: { c: '$_id.c', src: '$_id.src' }, sessions: { $sum: 1 } } },
      { $sort: { sessions: -1 } },
      { $limit: 10 },
    ]),
    AnalyticsEventModel.aggregate<{ _id: string; sessions: number }>([
      { $match: { ...match, 'metadata.referrerHost': { $nin: [null, ''] } } },
      { $group: { _id: { s: '$sessionId', h: '$metadata.referrerHost' } } },
      { $group: { _id: '$_id.h', sessions: { $sum: 1 } } },
      { $sort: { sessions: -1 } },
      { $limit: 10 },
    ]),
  ])
  const leadsBy = new Map(forms.map((f) => [String(f._id), f.n]))
  const sessionsBy = new Map(bySession.map((s) => [String(s._id), s]))
  const sources = new Set<string>([...TRAFFIC_SOURCES.filter((s) => sessionsBy.has(s) || leadsBy.has(s)), ...sessionsBy.keys(), ...leadsBy.keys()])
  const bySource: TrafficRow[] = [...sources]
    .map((source) => ({
      source,
      sessions: sessionsBy.get(source)?.sessions ?? 0,
      pageviews: sessionsBy.get(source)?.pageviews ?? 0,
      leads: leadsBy.get(source) ?? 0,
    }))
    .sort((a, b) => b.sessions - a.sessions || b.leads - a.leads)
  const sum = (k: keyof Omit<TrafficRow, 'source'>) => bySource.reduce((t, row) => t + row[k], 0)
  return {
    totals: { sessions: sum('sessions'), pageviews: sum('pageviews'), leads: sum('leads') },
    bySource,
    topCampaigns: campaigns.map((c) => ({ campaign: c._id.c, source: c._id.src || 'unknown', sessions: c.sessions })),
    topReferrers: referrers.map((x) => ({ host: x._id, sessions: x.sessions })),
  }
}

async function emailPart(r: Range): Promise<EmailStats> {
  const inRange = { $gte: r.from, $lt: r.to }
  const sg = db().collection<SgStored>(SENDGRID_EVENTS_COLLECTION)
  const clicks = await db()
    .collection(EMAIL_CLICK_LOG_COLLECTION)
    .aggregate<{ n: number }>([
      { $match: { at: inRange } },
      { $group: { _id: { e: '$email', c: '$campaign' } } },
      { $count: 'n' },
    ])
    .toArray()
  const clicked = clicks[0]?.n ?? 0

  const [processed] = await sg
    .aggregate<{ sent: number; recipients: number }>([
      { $match: { event: 'processed', at: inRange } },
      { $group: { _id: null, ids: { $addToSet: '$messageId' }, emails: { $addToSet: '$email' } } },
      { $project: { sent: { $size: '$ids' }, recipients: { $size: '$emails' } } },
    ])
    .toArray()

  if (processed && processed.sent > 0) {
    const [delivered, opens] = await Promise.all([
      sg.aggregate<{ n: number }>([
        { $match: { event: 'delivered', at: inRange } },
        { $group: { _id: '$messageId' } },
        { $count: 'n' },
      ]).toArray(),
      sg.aggregate<{ _id: string; human: boolean }>([
        { $match: { event: 'open', at: inRange } },
        { $group: { _id: '$messageId', human: { $max: { $cond: [{ $eq: ['$machineOpen', true] }, false, true] } } } },
      ]).toArray(),
    ])
    const deliveredN = delivered[0]?.n ?? 0
    const human = opens.filter((o) => o.human).length
    return {
      basis: 'sendgrid',
      sent: processed.sent,
      delivered: deliveredN,
      uniqueRecipients: processed.recipients,
      opened: opens.length,
      openedHuman: human,
      machineOpens: opens.length - human,
      openRateHuman: rate(human, deliveredN || processed.sent),
      clicked,
      clickRate: rate(clicked, deliveredN || processed.sent),
    }
  }

  // No SendGrid events yet: FHF's own send logs and pixel opens.
  const fromLog = async (name: string) =>
    (
      await db()
        .collection(name)
        .aggregate<{ sent: number; opened: number; emails: string[] }>([
          { $match: { sentAt: inRange } },
          {
            $group: {
              _id: null,
              sent: { $sum: 1 },
              opened: { $sum: { $cond: [{ $gt: ['$opens', 0] }, 1, 0] } },
              emails: { $addToSet: '$email' },
            },
          },
        ])
        .toArray()
    )[0]
  const [alerts, others] = await Promise.all([fromLog(ALERT_EMAIL_LOG_COLLECTION), fromLog(EMAIL_SEND_LOG_COLLECTION)])
  const sent = (alerts?.sent ?? 0) + (others?.sent ?? 0)
  return {
    basis: 'fhf_logs',
    sent,
    delivered: null,
    uniqueRecipients: new Set([...(alerts?.emails ?? []), ...(others?.emails ?? [])]).size,
    opened: (alerts?.opened ?? 0) + (others?.opened ?? 0),
    openedHuman: null,
    machineOpens: null,
    openRateHuman: null,
    clicked,
    clickRate: rate(clicked, sent),
  }
}

export async function trafficEmailReport(from?: string, to?: string, now = new Date()): Promise<TrafficEmailReport> {
  const r = reportRange(from, to, now)
  const [traffic, email] = await Promise.all([trafficPart(r), emailPart(r)])
  const notes: string[] = []
  if (traffic.bySource.some((s) => s.source === 'unknown' && s.sessions > 0)) {
    notes.push('"unknown" is traffic recorded before pages started sending their source.')
  }
  if (email.basis === 'fhf_logs') {
    notes.push(
      'Human opens need SendGrid events: in SendGrid turn on Open Tracking, and in the Event Webhook turn on Processed, Delivered and Opened. Until then opens are pixel opens, which include Apple Mail auto-opens, and sends count only alerts and home value emails.',
    )
  }
  return { range: { from: r.fromDay, to: r.toDay, tz: 'America/New_York' }, traffic, email, notes }
}
