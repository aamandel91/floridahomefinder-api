/**
 * Home-value biweekly subscription: persist opt-ins, send initial + scheduled
 * valuation emails with comps, and support admin preview/test.
 */

import crypto from 'node:crypto'
import { tenant as backendTenant } from '../config/tenant.config.js'
import {
  HomeValueSubscriptionModel,
  normalizeHomeValueAddress,
  type IHomeValueAddress,
  type IHomeValueDetails,
  type IHomeValueSubscription,
} from '../models/HomeValueSubscription.js'
import { dueThisHour } from './alertTiming.js'
import { lastRunHour, spacedOut } from './recentEmails.js'
import { runCma, type CmaComparable, type CmaResult } from './cma.js'
import { createCmaReport } from './cmaReport.js'
import { publicSellerDemand } from './agentTools.js'
import {
  buildHomeValueEmailHtml,
  sendHomeValueEmail,
  type HomeValueEmailPayload,
} from './homeValueEmail.js'
import { applyTagsToPerson } from './suresend.js'
import { logger } from './instances.js'
import { emailEnabled } from './emailSwitches.js'

export const HOME_VALUE_UPDATES_TAG = 'Home Value Updates'
export const BIWEEKLY_MS = 14 * 24 * 60 * 60 * 1000
/** One-time report rows use this nextSendAt so the biweekly cron never picks them up. */
export const HOME_VALUE_BIWEEKLY_PAUSED = new Date('2099-01-01T12:00:00.000Z')

export interface SubscribeInput {
  email: string
  name?: string
  phone?: string
  /** SiteUser._id when saving while authenticated. */
  siteUserId?: string
  address: IHomeValueAddress
  details: IHomeValueDetails
  lat?: number
  long?: number
  /** Precomputed CMA result from the same submit (avoids a second Repliers round-trip). */
  estimate?: CmaResult
  suresendLeadId?: string
  /** When false, persist the estimate but skip the initial email. Default true. */
  sendInitialEmail?: boolean
  /** When true, schedule biweekly valuation emails and apply the CRM tag. Default false. */
  biweeklyOptIn?: boolean
}

/** Public DTO for restoring a signed-in user's last home valuation. */
export interface SavedHomeValueDto {
  subscriptionId: string
  email: string
  address: IHomeValueAddress & { fullText?: string; display?: string }
  details: IHomeValueDetails
  lat?: number
  long?: number
  estimate: {
    value: number
    low: number
    high: number
  }
  comparables: CmaComparable[]
  reportToken?: string
  reportUrl?: string
  updatedAt: string
}

function propertyAddressLine(address: IHomeValueAddress): string {
  if (address.fullText?.trim()) return address.fullText.trim()
  return [
    [address.streetNumber, address.streetName, address.streetSuffix]
      .filter(Boolean)
      .join(' '),
    address.unitNumber ? `#${address.unitNumber}` : '',
    address.city,
    address.state || 'FL',
    address.zip,
  ]
    .filter(Boolean)
    .join(', ')
}

/** Public site page that completes one-click unsubscribe. */
function unsubscribePageUrl(token: string): string {
  const siteUrl = backendTenant.brand.siteUrl.replace(/\/$/, '')
  return `${siteUrl}/home-value/unsubscribe?token=${encodeURIComponent(token)}`
}

function emailPayloadFromSub(
  sub: IHomeValueSubscription,
  estimate: {
    value: number
    low: number
    high: number
    comparables: CmaComparable[]
  },
  opts: {
    isUpdate?: boolean
    isTest?: boolean
    previousValue?: number | null
    viewUrl?: string
    buyers?: number | null
  } = {},
): HomeValueEmailPayload {
  return {
    toEmail: sub.email,
    toName: sub.name,
    propertyAddress: propertyAddressLine(sub.address),
    value: estimate.value,
    low: estimate.low,
    high: estimate.high,
    previousValue: opts.previousValue ?? null,
    comparables: estimate.comparables,
    unsubscribeUrl: unsubscribePageUrl(sub.unsubscribeToken),
    viewUrl: opts.viewUrl,
    isTest: opts.isTest,
    isUpdate: opts.isUpdate,
    subscriptionId: String(sub._id),
    buyers: opts.buyers ?? null,
  }
}

/** Buyer count for the email; never blocks a send. */
async function buyersFor(sub: IHomeValueSubscription, value: number): Promise<number | null> {
  try {
    const d = await publicSellerDemand({
      zip: sub.address?.zip,
      city: sub.address?.city,
      lat: sub.lat,
      long: sub.long,
      price: value,
      beds: sub.details?.numBedrooms,
    })
    return d?.count ?? null
  } catch {
    return null
  }
}

/** Persist a shareable CMA snapshot for the email CTA (estimate lives on the page, not in the email). */
async function createViewUrlForEstimate(
  sub: IHomeValueSubscription,
  estimate: CmaResult,
): Promise<{ viewUrl: string; reportToken: string }> {
  const report = await createCmaReport({
    address: sub.address,
    details: sub.details,
    lat: estimate.lat ?? sub.lat,
    long: estimate.long ?? sub.long,
    estimate,
  })
  return { viewUrl: report.url, reportToken: report.token }
}

async function tagSureSend(personId: string | undefined): Promise<void> {
  if (!personId) return
  try {
    await applyTagsToPerson(personId, [HOME_VALUE_UPDATES_TAG])
  } catch (err) {
    logger.warn({ err, personId }, '[home-value] failed to apply SureSend tag')
  }
}

export async function subscribeHomeValue(
  input: SubscribeInput,
): Promise<{
  subscriptionId: string
  emailed: boolean
  reportToken?: string
  reportUrl?: string
}> {
  const email = input.email.trim().toLowerCase()
  if (!email || !email.includes('@')) {
    throw new Error('INVALID_EMAIL')
  }

  const normalizedAddress = normalizeHomeValueAddress(input.address)
  if (!normalizedAddress) {
    throw new Error('INVALID_ADDRESS')
  }

  // Prefer a fresh CMA when the client estimate has no comps (legacy clients
  // used a broken /listings/search path that often persisted empty arrays).
  let estimate = input.estimate
  const clientComps = estimate?.comparables?.length ?? 0
  if (!estimate || clientComps === 0) {
    estimate = await runCma({
      address: input.address,
      details: input.details,
      lat: input.lat,
      long: input.long,
    })
  }

  const now = new Date()
  const biweeklyOptIn = input.biweeklyOptIn === true
  const nextSendAt = biweeklyOptIn
    ? new Date(now.getTime() + BIWEEKLY_MS)
    : HOME_VALUE_BIWEEKLY_PAUSED

  let sub = await HomeValueSubscriptionModel.findOne({
    email,
    normalizedAddress,
    status: 'active',
  })

  if (!sub) {
    // Reactivate a previously unsubscribed row for the same address, or create new.
    sub = await HomeValueSubscriptionModel.findOne({ email, normalizedAddress })
  }

  if (sub) {
    sub.name = input.name || sub.name
    sub.phone = input.phone || sub.phone
    sub.address = { ...sub.address, ...input.address }
    sub.details = { ...sub.details, ...input.details }
    sub.lat = estimate.lat ?? input.lat ?? sub.lat
    sub.long = estimate.long ?? input.long ?? sub.long
    sub.status = 'active'
    sub.unsubscribedAt = null
    if (input.biweeklyOptIn !== undefined) {
      sub.biweeklyOptIn = biweeklyOptIn
      sub.nextSendAt = nextSendAt
    } else if (sub.biweeklyOptIn) {
      sub.nextSendAt = new Date(now.getTime() + BIWEEKLY_MS)
    }
    sub.optInAt = now
    sub.lastError = undefined
    if (input.siteUserId) sub.siteUserId = input.siteUserId
    if (input.suresendLeadId) sub.suresendLeadId = input.suresendLeadId
    if (!sub.unsubscribeToken) {
      sub.unsubscribeToken = crypto.randomBytes(24).toString('hex')
    }
  } else {
    sub = new HomeValueSubscriptionModel({
      email,
      name: input.name,
      phone: input.phone,
      siteUserId: input.siteUserId,
      normalizedAddress,
      address: input.address,
      details: input.details,
      lat: estimate.lat ?? input.lat,
      long: estimate.long ?? input.long,
      nextSendAt,
      biweeklyOptIn,
      optInAt: now,
      status: 'active',
      suresendLeadId: input.suresendLeadId,
      unsubscribeToken: crypto.randomBytes(24).toString('hex'),
    })
  }

  // Always persist the latest estimate + shareable report (email is optional).
  const view = await createViewUrlForEstimate(sub, estimate)
  const reportToken = view.reportToken
  const reportUrl = view.viewUrl
  sub.lastValue = estimate.value
  sub.lastLow = estimate.low
  sub.lastHigh = estimate.high
  sub.lastComparables = estimate.comparables
  sub.lastReportToken = reportToken

  const sendInitial = input.sendInitialEmail !== false
  let emailed = false
  if (sendInitial) {
    await sendHomeValueEmail(
      emailPayloadFromSub(sub, estimate, {
        isUpdate: false,
        previousValue: null,
        viewUrl: view.viewUrl,
        buyers: await buyersFor(sub, estimate.value),
      }),
    )
    emailed = true
    sub.lastSentAt = now
  }

  await sub.save()
  if (biweeklyOptIn) {
    await tagSureSend(input.suresendLeadId || sub.suresendLeadId)
  }

  return { subscriptionId: String(sub._id), emailed, reportToken, reportUrl }
}

function reportUrlFromToken(token: string | undefined): string | undefined {
  if (!token) return undefined
  const siteUrl = backendTenant.brand.siteUrl.replace(/\/$/, '')
  return `${siteUrl}/cma/${token}`
}

function toSavedDto(sub: IHomeValueSubscription): SavedHomeValueDto {
  const fullText = propertyAddressLine(sub.address)
  return {
    subscriptionId: String(sub._id),
    email: sub.email,
    address: {
      ...sub.address,
      fullText,
      display: fullText,
    },
    details: sub.details || {},
    lat: sub.lat,
    long: sub.long,
    estimate: {
      value: Number(sub.lastValue) || 0,
      low: Number(sub.lastLow) || 0,
      high: Number(sub.lastHigh) || 0,
    },
    comparables: Array.isArray(sub.lastComparables) ? sub.lastComparables : [],
    reportToken: sub.lastReportToken,
    reportUrl: reportUrlFromToken(sub.lastReportToken),
    updatedAt: (sub.updatedAt || new Date()).toISOString(),
  }
}

/** Latest saved valuation for a site user (by email and/or siteUserId). */
export async function getSavedHomeValueForAccount(input: {
  email: string
  siteUserId?: string
}): Promise<SavedHomeValueDto | null> {
  const email = input.email.trim().toLowerCase()
  if (!email.includes('@')) return null

  const or: Record<string, unknown>[] = [{ email }]
  if (input.siteUserId) or.push({ siteUserId: input.siteUserId })

  const sub = await HomeValueSubscriptionModel.findOne({
    status: 'active',
    lastValue: { $exists: true, $ne: null },
    $or: or,
  })
    .sort({ updatedAt: -1 })
    .exec()

  if (!sub || sub.lastValue == null) return null
  return toSavedDto(sub)
}

export async function unsubscribeByToken(
  token: string,
): Promise<{ ok: boolean }> {
  if (!token) return { ok: false }
  const sub = await HomeValueSubscriptionModel.findOne({ unsubscribeToken: token })
  if (!sub) return { ok: true } // do not leak existence
  sub.status = 'unsubscribed'
  sub.unsubscribedAt = new Date()
  await sub.save()
  // Also unsubscribe any other active rows for the same email (one-click covers all HV updates).
  await HomeValueSubscriptionModel.updateMany(
    { email: sub.email, status: 'active', _id: { $ne: sub._id } },
    { $set: { status: 'unsubscribed', unsubscribedAt: new Date() } },
  )
  return { ok: true }
}

/**
 * `bestHour` (scheduled hourly run): a due update waits for the owner's usual
 * hour that day (defaultHour without enough history) and at least 2 hours
 * after any other email we sent them (recentEmails.ts); nextSendAt keeps it
 * from going twice, so a missed hour is made up later the same day.
 */
export async function processDueHomeValueUpdates(limit = 25, opts: { bestHour?: { defaultHour: number } } = {}): Promise<{
  processed: number
  sent: number
  failed: number
}> {
  // Admin switch: leave subscriptions due so they send once it's back on.
  if (!(await emailEnabled('homeValueUpdates'))) return { processed: 0, sent: 0, failed: 0 }
  const now = new Date()
  const max = Math.min(100, Math.max(1, limit))
  let due = await HomeValueSubscriptionModel.find({
    status: 'active',
    nextSendAt: { $lte: now },
    $or: [{ biweeklyOptIn: true }, { biweeklyOptIn: { $exists: false } }],
  })
    .sort({ nextSendAt: 1 })
    .limit(opts.bestHour ? 2000 : max)
  if (opts.bestHour) {
    due = await dueThisHour(due, opts.bestHour.defaultHour, now, true)
    due = (await spacedOut(due, now, lastRunHour(opts.bestHour.defaultHour))).slice(0, max)
  }

  let sent = 0
  let failed = 0

  for (const sub of due) {
    try {
      const previousValue = sub.lastValue ?? null
      const estimate = await runCma({
        address: sub.address,
        details: sub.details,
        lat: sub.lat,
        long: sub.long,
      })

      const view = await createViewUrlForEstimate(sub, estimate)
      await sendHomeValueEmail(
        emailPayloadFromSub(sub, estimate, {
          isUpdate: true,
          previousValue,
          viewUrl: view.viewUrl,
          buyers: await buyersFor(sub, estimate.value),
        }),
      )

      const sentAt = new Date()
      sub.lastValue = estimate.value
      sub.lastLow = estimate.low
      sub.lastHigh = estimate.high
      sub.lastComparables = estimate.comparables
      sub.lastReportToken = view.reportToken
      sub.lastSentAt = sentAt
      sub.nextSendAt = new Date(sentAt.getTime() + BIWEEKLY_MS)
      sub.lat = estimate.lat ?? sub.lat
      sub.long = estimate.long ?? sub.long
      sub.lastError = undefined
      sub.status = 'active'
      await sub.save()
      sent += 1
    } catch (err) {
      failed += 1
      const msg = err instanceof Error ? err.message : String(err)
      logger.error({ err, subscriptionId: String(sub._id) }, '[home-value] biweekly send failed')
      sub.lastError = msg.slice(0, 500)
      // Retry in 1 day rather than blocking forever; keep status active unless permanent.
      sub.nextSendAt = new Date(Date.now() + 24 * 60 * 60 * 1000)
      if (msg === 'NO_COMPS' || msg === 'GEOCODE_FAILED') {
        sub.status = 'failed'
      }
      await sub.save().catch(() => {})
    }
  }

  return { processed: due.length, sent, failed }
}

export async function previewHomeValue(input: {
  address: IHomeValueAddress
  details: IHomeValueDetails
  lat?: number
  long?: number
  toName?: string
}): Promise<{
  estimate: CmaResult
  html: string
  subject: string
  text: string
  reportUrl: string
  reportToken: string
}> {
  const estimate = await runCma({
    address: input.address,
    details: input.details,
    lat: input.lat,
    long: input.long,
  })
  const report = await createCmaReport({
    address: input.address,
    details: input.details,
    lat: estimate.lat ?? input.lat,
    long: estimate.long ?? input.long,
    estimate,
  })
  const { subject, html, text } = buildHomeValueEmailHtml({
    toEmail: 'preview@example.com',
    toName: input.toName || 'Preview',
    propertyAddress: propertyAddressLine(input.address),
    value: estimate.value,
    low: estimate.low,
    high: estimate.high,
    previousValue: null,
    comparables: estimate.comparables,
    unsubscribeUrl: '#',
    viewUrl: report.url,
    isTest: true,
  })
  return { estimate, html, subject, text, reportUrl: report.url, reportToken: report.token }
}

export async function sendTestHomeValueEmail(input: {
  toEmail: string
  toName?: string
  address: IHomeValueAddress
  details: IHomeValueDetails
  lat?: number
  long?: number
}): Promise<{ estimate: CmaResult; messageId: string | null; reportUrl: string }> {
  const estimate = await runCma({
    address: input.address,
    details: input.details,
    lat: input.lat,
    long: input.long,
  })
  const report = await createCmaReport({
    address: input.address,
    details: input.details,
    lat: estimate.lat ?? input.lat,
    long: estimate.long ?? input.long,
    estimate,
  })
  const result = await sendHomeValueEmail({
    toEmail: input.toEmail.trim().toLowerCase(),
    toName: input.toName,
    propertyAddress: propertyAddressLine(input.address),
    value: estimate.value,
    low: estimate.low,
    high: estimate.high,
    previousValue: null,
    comparables: estimate.comparables,
    unsubscribeUrl: '#',
    viewUrl: report.url,
    isTest: true,
  })
  return { estimate, messageId: result.messageId, reportUrl: report.url }
}
