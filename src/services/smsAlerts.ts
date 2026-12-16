import crypto from 'node:crypto'
import mongoose from 'mongoose'
import config from '../config.js'
import { tenant } from '../config/tenant.config.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { sendSms, toE164 } from './sms.js'

/**
 * Text alerts for buyers' saved searches (Twilio). Rules (Andy, 2026-12-14):
 * - Only buyers who ticked the separate, unchecked text opt-in; we keep the
 *   exact consent wording, time, phone and IP.
 * - 8 AM to 8 PM Eastern only (Florida telemarketing law), and at most 3
 *   alert texts to a number in 24 hours.
 * - STOP (or a Twilio "opted out" error) ends texts at once; START resumes.
 * - Off until SMS_ALERTS_LIVE=1 and the Twilio keys are set on Render.
 */

const TZ = 'America/New_York'
export const MAX_TEXTS_PER_DAY = 3
const LOG_COLLECTION = 'sms_alert_log'

// Twilio's standard opt-out / opt-in keywords.
const STOP_WORDS = new Set(['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT', 'OPTOUT', 'REVOKE'])
const START_WORDS = new Set(['START', 'UNSTOP', 'YES'])

export function smsAlertsLive(): boolean {
  return process.env['SMS_ALERTS_LIVE'] === '1'
}

/** True from 8:00 AM to 7:59 PM Eastern. */
export function withinTextHours(now = new Date()): boolean {
  const hour = Number(
    new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', hourCycle: 'h23' }).format(now),
  )
  return hour >= 8 && hour < 20
}

/** One short text that fits one 160-character segment. */
export function buildAlertText(input: { count: number; searchName?: string; searchId: string }, siteUrl: string): string {
  // Bare host keeps it short; phones still turn it into a link.
  const host = siteUrl.replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, '')
  // Plain characters only: one emoji or curly quote doubles the cost.
  const name = (input.searchName || '').replace(/[^\x20-\x7e]/g, '').replace(/"/g, "'").trim().slice(0, 20).trim()
  const homes = input.count === 1 ? '1 new home' : `${input.count} new homes`
  return [
    `${tenant.brand.siteName}: ${homes}${name ? ` for "${name}"` : ''}.`,
    `${host}/account/saved-searches/${input.searchId}`,
    'Reply STOP to opt out',
  ].join(' ')
}

/**
 * Text to the agent who ticked "Text me" on a lead's search (their own
 * choice in the SureSend widget, so no buyer opt-in rules): what just went
 * to the lead, with the first home's link.
 */
export function buildAgentText(input: {
  count: number
  leadName?: string
  searchName?: string
  firstAddress?: string
  firstUrl?: string
}): string {
  const plain = (v?: string, max = 30) =>
    (v || '').replace(/[^\x20-\x7e]/g, '').replace(/"/g, "'").trim().slice(0, max).trim()
  const homes = input.count === 1 ? '1 new home' : `${input.count} new homes`
  const lead = plain(input.leadName, 30) || 'your lead'
  const search = plain(input.searchName, 30)
  return [
    `${tenant.brand.siteName}: emailed ${homes} to ${lead}${search ? ` ("${search}")` : ''}.`,
    input.firstAddress ? `${plain(input.firstAddress, 40)}${input.firstUrl ? ` ${input.firstUrl}` : ''}` : '',
  ]
    .filter(Boolean)
    .join(' ')
}

/** Send the agent's text. No quiet hours: the agent turned it on for themselves. */
export async function sendAgentText(phone: string, body: string): Promise<{ sent: boolean; reason?: string }> {
  const r = await sendSms(phone, body)
  return 'reason' in r ? { sent: false, reason: r.reason } : { sent: true }
}

/** "STOP" → 'stop', "start" → 'start', anything else → null. */
export function keywordAction(body: string | undefined): 'stop' | 'start' | null {
  const word = String(body || '').trim().toUpperCase()
  if (STOP_WORDS.has(word)) return 'stop'
  if (START_WORDS.has(word)) return 'start'
  return null
}

/**
 * Twilio request signature: base64 HMAC-SHA1 of the full URL followed by each
 * POST param name and value, sorted by name.
 */
export function twilioSignature(authToken: string, url: string, params: Record<string, string>): string {
  const data = Object.keys(params)
    .sort()
    .reduce((acc, key) => acc + key + params[key], url)
  return crypto.createHmac('sha1', authToken).update(Buffer.from(data, 'utf8')).digest('base64')
}

export function verifyTwilioSignature(
  authToken: string,
  url: string,
  params: Record<string, string>,
  signature: string,
): boolean {
  const expected = Buffer.from(twilioSignature(authToken, url, params))
  const given = Buffer.from(signature || '')
  return expected.length === given.length && crypto.timingSafeEqual(expected, given)
}

// ── Opt-in records ───────────────────────────────────────────────────────────

export async function smsAlertStatus(userId: string): Promise<{ optedIn: boolean; phone?: string }> {
  const user = await SiteUserModel.findById(userId).select({ smsAlerts: 1, phone: 1 }).lean()
  const sms = user?.smsAlerts
  return { optedIn: Boolean(sms?.phone && !sms.optedOutAt), phone: sms?.phone || user?.phone || undefined }
}

export async function optInSmsAlerts(
  userId: string,
  input: { phone: unknown; consentText: unknown; ip?: string },
): Promise<{ ok: true; phone: string } | { ok: false; reason: string }> {
  const phone = toE164(typeof input.phone === 'string' ? input.phone : '')
  if (!phone) return { ok: false, reason: 'Enter a 10-digit US mobile number' }
  const consentText = typeof input.consentText === 'string' ? input.consentText.trim().slice(0, 2000) : ''
  if (consentText.length < 20) return { ok: false, reason: 'Consent wording is required' }
  await SiteUserModel.updateOne(
    { _id: userId },
    { $set: { smsAlerts: { phone, consentText, consentAt: new Date(), ip: input.ip } } },
  )
  return { ok: true, phone }
}

export async function optOutSmsAlerts(userId: string): Promise<void> {
  await SiteUserModel.updateOne(
    { _id: userId, 'smsAlerts.phone': { $exists: true } },
    { $set: { 'smsAlerts.optedOutAt': new Date() } },
  )
}

/** Inbound STOP / START from a phone (Twilio webhook). Returns users changed. */
export async function applyInboundKeyword(fromRaw: string, body: string): Promise<number> {
  const action = keywordAction(body)
  const phone = toE164(fromRaw)
  if (!action || !phone) return 0
  const update =
    action === 'stop'
      ? { $set: { 'smsAlerts.optedOutAt': new Date() } }
      : { $unset: { 'smsAlerts.optedOutAt': 1 } }
  const res = await SiteUserModel.updateMany({ 'smsAlerts.phone': phone }, update)
  return res.modifiedCount
}

// ── Sending ──────────────────────────────────────────────────────────────────

function log(): mongoose.mongo.Collection<{ to: string; userId: string; searchId: string; sid: string; at: Date }> {
  const db = mongoose.connection.db
  if (!db) throw new Error('Database not connected')
  return db.collection(LOG_COLLECTION)
}

let indexesReady = false
async function ensureIndexes(): Promise<void> {
  if (indexesReady) return
  await log().createIndex({ to: 1, at: -1 })
  await log().createIndex({ at: 1 }, { expireAfterSeconds: 400 * 24 * 60 * 60 })
  indexesReady = true
}

export type SmsAlertResult = { sent: boolean; reason?: string }

/**
 * Text the buyer that their saved search has new homes. Called after the
 * alert email; never throws into the email flow's result.
 */
export async function sendSmsAlert(
  input: { userId: string; searchId: string; searchName?: string; count: number },
  now = new Date(),
): Promise<SmsAlertResult> {
  if (!smsAlertsLive()) return { sent: false, reason: 'not_live' }
  if (input.count < 1) return { sent: false, reason: 'no_homes' }
  if (!withinTextHours(now)) return { sent: false, reason: 'quiet_hours' }
  const user = await SiteUserModel.findById(input.userId).select({ smsAlerts: 1 }).lean()
  const sms = user?.smsAlerts
  if (!sms?.phone || sms.optedOutAt) return { sent: false, reason: 'not_opted_in' }

  await ensureIndexes()
  const recent = await log().countDocuments({ to: sms.phone, at: { $gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) } })
  if (recent >= MAX_TEXTS_PER_DAY) return { sent: false, reason: 'daily_cap' }

  const result = await sendSms(sms.phone, buildAlertText(input, tenant.brand.siteUrl))
  if ('reason' in result) {
    // 21610: the number texted STOP to our Twilio number.
    if (result.reason.includes('_21610')) await optOutSmsAlerts(input.userId)
    return { sent: false, reason: result.reason }
  }
  await log().insertOne({ to: sms.phone, userId: input.userId, searchId: input.searchId, sid: result.sid, at: now })
  return { sent: true }
}

/** Twilio auth token, for the inbound webhook's signature check. */
export function twilioAuthToken(): string {
  return config.twilio.authToken || ''
}
