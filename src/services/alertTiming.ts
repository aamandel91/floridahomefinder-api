/**
 * When to send each lead's saved-search alerts (Sierra webinar idea, Andy
 * 2026-12-17).
 *
 * 1. Send hour: the hour (Eastern) the lead is most often active, learned from
 *    their email clicks, human email opens and listing views over the last 60
 *    days. Leads without enough history get the default 6:30 AM send.
 * 2. Hot leads: a lead who viewed 8+ homes over 2+ days in the last 3 days
 *    gets new matches within 10 minutes (the instant run) for the next day,
 *    instead of once a day. A frequency the lead or agent chose that is slower
 *    than daily is never sped up.
 *
 * refreshAlertTiming runs hourly, just before the hourly digest run, and
 * writes sendHour / hotUntil onto the lead's active site searches.
 */
import mongoose from 'mongoose'

import { LeadViewEventModel } from '../models/LeadViewEvent.js'
import { SavedSearchModel } from '../models/SavedSearch.js'
import { SiteUserModel } from '../models/SiteUser.js'
import type { CrmListingPreview } from './crmSavedSearchEmail.js'

// Same collections as trafficEmailReport.ts (not imported: it pulls in config).
const EMAIL_CLICK_LOG_COLLECTION = 'email_click_log'
const SENDGRID_EVENTS_COLLECTION = 'sendgrid_events'

const HOUR_MS = 3_600_000
const DAY_MS = 24 * HOUR_MS

export const TIMING_RULES = {
  lookbackDays: 60,
  /** Weighted activity needed before the send hour moves off the default. */
  minWeight: 6,
  /** …spread over at least this many different days. */
  minDays: 3,
  /** Earliest and latest send hour (Eastern). */
  earliestHour: 7,
  latestHour: 21,
  /** The digest run's default hour (6:30 AM Eastern). */
  defaultHour: 6,
  weights: { click: 3, open: 2, view: 1 },
  hot: { windowDays: 3, minViews: 8, minDays: 2, holdHours: 24 },
} as const

export type ActivityKind = 'click' | 'open' | 'view'
export type Activity = { at: Date; kind: ActivityKind }

/** Hour of day (0-23) and calendar day in Eastern time. */
export function easternParts(d: Date): { hour: number; day: string } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(d)
  const get = (t: string) => parts.find((p) => p.type === t)?.value || ''
  return { hour: Number(get('hour')) % 24, day: `${get('year')}-${get('month')}-${get('day')}` }
}

/** Midnight at the start of `now`'s Eastern day, as an instant. */
export function startOfEasternDay(now: Date): Date {
  const { hour } = easternParts(now)
  const back = new Date(now.getTime() - hour * HOUR_MS)
  // Trim minutes/seconds; DST days are off by at most an hour, which only
  // shifts the boundary inside the quiet night hours.
  back.setUTCMinutes(0, 0, 0)
  return back
}

/**
 * The send hour for this activity, or undefined when there isn't enough of it.
 * Each hour's score counts its neighbours at half weight, so 7:55 and 8:05
 * land together. The email goes out in the hour the lead is usually active,
 * kept between 7 AM and 9 PM.
 */
export function preferredSendHour(activity: Activity[], now: Date): number | undefined {
  const since = now.getTime() - TIMING_RULES.lookbackDays * DAY_MS
  const byHour = new Array<number>(24).fill(0)
  const days = new Set<string>()
  let total = 0
  for (const a of activity) {
    if (a.at.getTime() < since || a.at.getTime() > now.getTime()) continue
    const { hour, day } = easternParts(a.at)
    const w = TIMING_RULES.weights[a.kind]
    byHour[hour] += w
    total += w
    days.add(day)
  }
  if (total < TIMING_RULES.minWeight || days.size < TIMING_RULES.minDays) return undefined
  let best = -1
  let bestScore = -1
  for (let h = 0; h < 24; h++) {
    const score = byHour[h] + 0.5 * (byHour[(h + 23) % 24] + byHour[(h + 1) % 24])
    if (score > bestScore) {
      best = h
      bestScore = score
    }
  }
  return Math.min(TIMING_RULES.latestHour, Math.max(TIMING_RULES.earliestHour, best))
}

/** True when the lead's recent listing views make them "hot" right now. */
export function isHotLead(views: Date[], now: Date): boolean {
  const since = now.getTime() - TIMING_RULES.hot.windowDays * DAY_MS
  const recent = views.filter((v) => v.getTime() >= since && v.getTime() <= now.getTime())
  if (recent.length < TIMING_RULES.hot.minViews) return false
  return new Set(recent.map((v) => easternParts(v).day)).size >= TIMING_RULES.hot.minDays
}

/**
 * Which searches the hourly digest run handles at `hour` (Eastern): those
 * whose send hour has come (a missed run catches up later the same day), and
 * those with no learned hour from the default hour on.
 */
export function dueHourQuery(hour: number): Record<string, unknown> {
  const or: Record<string, unknown>[] = [{ sendHour: { $lte: hour } }]
  if (hour >= TIMING_RULES.defaultHour) or.push({ sendHour: { $exists: false } }, { sendHour: null })
  return { $or: or }
}

/**
 * Sections for one combined alert email (a lead with several searches due
 * together): each search keeps its own homes, minus any
 * already shown in an earlier section. Sections left empty are dropped.
 * Pure (tested).
 */
export function combinedSections<T extends { listings: CrmListingPreview[] }>(items: T[]): Array<T & { shown: CrmListingPreview[] }> {
  const seen = new Set<string>()
  const out: Array<T & { shown: CrmListingPreview[] }> = []
  for (const it of items) {
    const shown = it.listings.filter((l) => !seen.has(l.mlsNumber))
    for (const l of shown) seen.add(l.mlsNumber)
    if (shown.length) out.push({ ...it, shown })
  }
  return out
}

function db(): mongoose.mongo.Db {
  const d = mongoose.connection.db
  if (!d) throw new Error('Database not connected')
  return d
}

/**
 * Learn each lead's send hour and hot status and write them onto their active
 * site searches. Only leads with an active site search are looked at.
 */
export async function refreshAlertTiming(now = new Date()): Promise<{
  leads: number
  learned: number
  hot: number
}> {
  const since = new Date(now.getTime() - TIMING_RULES.lookbackDays * DAY_MS)
  const searches = await SavedSearchModel.find(
    { deliveryMode: 'site_digest', deliveryStatus: 'active', source: 'site' },
    { userId: 1, email: 1 },
  ).lean()
  const leads = new Map<string, string>()
  for (const s of searches) {
    if (s.userId && s.email) leads.set(String(s.userId), String(s.email).toLowerCase())
  }
  if (!leads.size) return { leads: 0, learned: 0, hot: 0 }

  const { byEmail, viewsByUser } = await loadActivity(leads, [...new Set(leads.values())], since)

  let learned = 0
  let hot = 0
  const ops: mongoose.AnyBulkWriteOperation[] = []
  for (const [uid, email] of leads) {
    const hour = preferredSendHour(byEmail.get(email) || [], now)
    const isHot = isHotLead(viewsByUser.get(uid) || [], now)
    if (hour !== undefined) learned++
    if (isHot) hot++
    const set: Record<string, unknown> = {}
    const unset: Record<string, 1> = {}
    if (hour !== undefined) set['sendHour'] = hour
    else unset['sendHour'] = 1
    // Hot status holds for a day after the last hot check.
    if (isHot) set['hotUntil'] = new Date(now.getTime() + TIMING_RULES.hot.holdHours * HOUR_MS)
    ops.push({
      updateMany: {
        filter: { userId: new mongoose.Types.ObjectId(uid), deliveryMode: 'site_digest' },
        update: {
          ...(Object.keys(set).length ? { $set: set } : {}),
          ...(Object.keys(unset).length ? { $unset: unset } : {}),
        },
        // Not a change to the search: leave updatedAt alone (the auto-search
        // job picks leads by recently updated searches).
        timestamps: false,
      },
    })
  }
  if (ops.length) await SavedSearchModel.bulkWrite(ops as never, { ordered: false })
  return { leads: leads.size, learned, hot }
}

/** Clicks, human opens and listing views since `since`, by email (and views by user id). */
async function loadActivity(
  leads: Map<string, string>,
  emails: string[],
  since: Date,
): Promise<{ byEmail: Map<string, Activity[]>; viewsByUser: Map<string, Date[]> }> {
  const userIds = [...leads.keys()].map((id) => new mongoose.Types.ObjectId(id))
  const [views, clicks, opens] = await Promise.all([
    LeadViewEventModel.find({ userId: { $in: userIds }, viewedAt: { $gte: since } }, { userId: 1, viewedAt: 1 }).lean(),
    db()
      .collection<{ email: string; at: Date }>(EMAIL_CLICK_LOG_COLLECTION)
      .find({ email: { $in: emails }, at: { $gte: since } }, { projection: { email: 1, at: 1 } })
      .toArray(),
    db()
      .collection<{ email: string; at: Date; machineOpen?: boolean; event: string }>(SENDGRID_EVENTS_COLLECTION)
      .find(
        { event: 'open', machineOpen: { $ne: true }, email: { $in: emails }, at: { $gte: since } },
        { projection: { email: 1, at: 1 } },
      )
      .toArray(),
  ])

  const byEmail = new Map<string, Activity[]>()
  const push = (email: string, a: Activity) => {
    const list = byEmail.get(email) || []
    list.push(a)
    byEmail.set(email, list)
  }
  const viewsByUser = new Map<string, Date[]>()
  for (const v of views) {
    const uid = String(v.userId)
    const email = leads.get(uid)
    if (!email) continue
    push(email, { at: new Date(v.viewedAt), kind: 'view' })
    viewsByUser.set(uid, [...(viewsByUser.get(uid) || []), new Date(v.viewedAt)])
  }
  for (const c of clicks) push(c.email, { at: new Date(c.at), kind: 'click' })
  for (const o of opens) push(o.email, { at: new Date(o.at), kind: 'open' })
  return { byEmail, viewsByUser }
}

/**
 * Lead emails sent at each lead's usual hour (open house, sold homes, home
 * value updates; Andy 2026-12-17). Keeps the rows due in `now`'s hour:
 * their learned hour, or `defaultHour` when there isn't enough history.
 * `catchUp` also keeps rows whose hour already passed today (for a job that
 * marks what it sent, so a missed run is made up later the same day).
 */
export async function dueThisHour<T extends { email?: string | null }>(
  rows: T[],
  defaultHour: number,
  now = new Date(),
  catchUp = false,
): Promise<T[]> {
  if (!rows.length) return rows
  const hours = await sendHoursByEmail(rows.map((r) => String(r.email || '')), now)
  const nowHour = easternParts(now).hour
  return rows.filter((r) => isDueAtHour(hours.get(String(r.email || '').toLowerCase()), defaultHour, nowHour, catchUp))
}

/** Pure (tested): is a lead with this learned hour due at `nowHour`? */
export function isDueAtHour(hour: number | undefined, defaultHour: number, nowHour: number, catchUp = false): boolean {
  const at = hour ?? defaultHour
  return catchUp ? at <= nowHour : at === nowHour
}

/** Each email's usual hour (Eastern), when there's enough history; same rules as saved search alerts. */
export async function sendHoursByEmail(emails: string[], now = new Date()): Promise<Map<string, number>> {
  const list = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))]
  const out = new Map<string, number>()
  if (!list.length) return out
  const since = new Date(now.getTime() - TIMING_RULES.lookbackDays * DAY_MS)
  const users = await SiteUserModel.find({ email: { $in: list } }, { email: 1 }).lean()
  const leads = new Map(users.map((u) => [String(u._id), String(u.email).toLowerCase()]))
  const { byEmail } = await loadActivity(leads, list, since)
  for (const email of list) {
    const hour = preferredSendHour(byEmail.get(email) || [], now)
    if (hour !== undefined) out.set(email, hour)
  }
  return out
}
