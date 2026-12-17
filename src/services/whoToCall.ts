import mongoose from 'mongoose'

import { LeadViewEventModel } from '../models/LeadViewEvent.js'
import { SavedSearchModel } from '../models/SavedSearch.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { logger } from './instances.js'
import {
  doNotContactPondIds,
  findPersonRoutingByEmail,
  listPonds,
  listUsers,
  personContactHistory,
  type PersonContactHistory,
} from './suresend.js'

/**
 * Who to call (Ruuster parity: leads_follow_up + leads_crm_segments).
 *
 * Starts from FHF's own activity (signed-in buyers who viewed, saved or
 * searched lately), finds each one in SureSend by email, and reads back the
 * newest call, outbound text and agent email. Leads nobody reached in
 * `quietDays` are the call list, counted by pond, stage and agent. People in
 * a Do Not Contact pond are never listed.
 *
 * Reads only. CRM changes go through services/crmChanges.ts (preview first).
 */

export type Engagement = 'viewed' | 'meaningful'
/** What counts as "reached": a call only, a call or text, or any of call/text/email. */
export type ContactKind = 'call' | 'call_or_text' | 'any'

export type WhoToCallCriteria = {
  engagement: Engagement
  /** The lead was active on the site within this many days. */
  activeDays: number
  /** Nobody reached them in this many days. */
  quietDays: number
  contact: ContactKind
  /** Most leads to look up in SureSend per run (3 API calls each). */
  maxLeads: number
}

export const DEFAULT_CRITERIA: WhoToCallCriteria = {
  engagement: 'viewed',
  activeDays: 14,
  quietDays: 30,
  contact: 'any',
  maxLeads: 150,
}

export type SiteEngagement = {
  views: number
  listings: number
  favorites: number
  savedSearches: number
}

export type WhoToCallLead = {
  email: string
  name?: string
  phone?: string
  crmPersonId: string
  stage?: string
  pond?: string
  agent?: string
  lastActivityAt?: string
  engagement: SiteEngagement
  lastCall?: string
  lastText?: string
  lastEmail?: string
  /** Newest touch that counts under the run's `contact` rule. */
  lastContactAt?: string
  /** Days since that touch; null = never reached. */
  daysQuiet: number | null
}

export type Count = { name: string; leads: number }

export type WhoToCallResult = {
  criteria: WhoToCallCriteria
  startedAt: Date
  finishedAt: Date
  summary: {
    activeOnSite: number
    engaged: number
    checked: number
    notInCrm: number
    doNotContact: number
    reachedRecently: number
    needCall: number
    lookupErrors: number
  }
  byPond: Count[]
  byStage: Count[]
  byAgent: Count[]
  leads: WhoToCallLead[]
}

const DAY_MS = 24 * 60 * 60 * 1000
export const RUNS_COLLECTION = 'who_to_call_runs'

// ── Pure rules (tested) ──────────────────────────────────────────────────────

/** Viewed = any listing view; meaningful = 3+ homes, a favorite or a saved search. */
export function isEngaged(e: SiteEngagement, level: Engagement): boolean {
  if (level === 'viewed') return e.views > 0 || e.favorites > 0 || e.savedSearches > 0
  return e.listings >= 3 || e.favorites > 0 || e.savedSearches > 0
}

export function engagementScore(e: SiteEngagement): number {
  return e.listings + e.views * 0.25 + e.favorites * 5 + e.savedSearches * 5
}

/** The newest touch that counts under the contact rule, or undefined. */
export function lastContactAt(h: PersonContactHistory, contact: ContactKind): string | undefined {
  const touches = [h.lastCall?.at]
  if (contact !== 'call') touches.push(h.lastText?.at)
  if (contact === 'any') touches.push(h.lastEmail?.at)
  const times = touches.filter((t): t is string => !!t).map((t) => Date.parse(t)).filter(Number.isFinite)
  return times.length ? new Date(Math.max(...times)).toISOString() : undefined
}

/** Whole days since `at`, or null when never. */
export function daysSince(at: string | undefined, now: Date): number | null {
  if (!at) return null
  return Math.max(0, Math.floor((now.getTime() - Date.parse(at)) / DAY_MS))
}

export function needsCall(daysQuiet: number | null, quietDays: number): boolean {
  return daysQuiet === null || daysQuiet >= quietDays
}

export function countBy(leads: WhoToCallLead[], key: (l: WhoToCallLead) => string | undefined, empty: string): Count[] {
  const counts = new Map<string, number>()
  for (const lead of leads) {
    const name = key(lead) || empty
    counts.set(name, (counts.get(name) || 0) + 1)
  }
  return [...counts.entries()]
    .map(([name, leads]) => ({ name, leads }))
    .sort((a, b) => b.leads - a.leads || a.name.localeCompare(b.name))
}

export function normalizeCriteria(input: Partial<Record<keyof WhoToCallCriteria, unknown>>): WhoToCallCriteria {
  const int = (v: unknown, def: number, min: number, max: number) => {
    const n = Math.round(Number(v))
    return Number.isFinite(n) && v !== '' && v != null ? Math.min(max, Math.max(min, n)) : def
  }
  const engagement: Engagement = input.engagement === 'meaningful' ? 'meaningful' : 'viewed'
  const contact: ContactKind =
    input.contact === 'call' || input.contact === 'call_or_text' ? input.contact : 'any'
  return {
    engagement,
    contact,
    activeDays: int(input.activeDays, DEFAULT_CRITERIA.activeDays, 1, 90),
    quietDays: int(input.quietDays, DEFAULT_CRITERIA.quietDays, 1, 365),
    maxLeads: int(input.maxLeads, DEFAULT_CRITERIA.maxLeads, 1, 500),
  }
}

// ── Data ─────────────────────────────────────────────────────────────────────

type Candidate = {
  email: string
  name?: string
  phone?: string
  lastActivityAt?: Date
  engagement: SiteEngagement
}

async function siteCandidates(c: WhoToCallCriteria, now: Date): Promise<{ active: number; engaged: Candidate[] }> {
  const since = new Date(now.getTime() - c.activeDays * DAY_MS)
  const users = await SiteUserModel.find({ lastActivityAt: { $gte: since } })
    .select('email name phone favorites lastActivityAt')
    .sort({ lastActivityAt: -1 })
    .limit(5000)
    .lean()
  if (!users.length) return { active: 0, engaged: [] }
  const ids = users.map((u) => u._id as mongoose.Types.ObjectId)
  const [views, searches] = await Promise.all([
    LeadViewEventModel.aggregate<{ _id: mongoose.Types.ObjectId; views: number; listings: string[] }>([
      { $match: { userId: { $in: ids }, viewedAt: { $gte: since } } },
      { $group: { _id: '$userId', views: { $sum: 1 }, listings: { $addToSet: '$mlsNumber' } } },
    ]),
    SavedSearchModel.aggregate<{ _id: mongoose.Types.ObjectId; n: number }>([
      { $match: { userId: { $in: ids }, autoManaged: { $ne: true } } },
      { $group: { _id: '$userId', n: { $sum: 1 } } },
    ]),
  ])
  const viewBy = new Map(views.map((v) => [String(v._id), v]))
  const searchBy = new Map(searches.map((s) => [String(s._id), s.n]))
  const engaged: Candidate[] = []
  for (const u of users) {
    const v = viewBy.get(String(u._id))
    const engagement: SiteEngagement = {
      views: v?.views ?? 0,
      listings: v?.listings.length ?? 0,
      favorites: Array.isArray(u.favorites) ? u.favorites.length : 0,
      savedSearches: searchBy.get(String(u._id)) ?? 0,
    }
    if (!isEngaged(engagement, c.engagement)) continue
    engaged.push({
      email: u.email,
      ...(u.name ? { name: u.name } : {}),
      ...(u.phone ? { phone: u.phone } : {}),
      ...(u.lastActivityAt ? { lastActivityAt: u.lastActivityAt } : {}),
      engagement,
    })
  }
  engaged.sort((a, b) => engagementScore(b.engagement) - engagementScore(a.engagement))
  return { active: users.length, engaged }
}

/** Contact history is cached for 2 hours per person: a re-run doesn't re-read SureSend. */
const historyCache = new Map<string, { at: number; value: PersonContactHistory }>()
const HISTORY_TTL_MS = 2 * 60 * 60 * 1000

async function cachedHistory(personId: string, email: string): Promise<PersonContactHistory> {
  const hit = historyCache.get(personId)
  if (hit && Date.now() - hit.at < HISTORY_TTL_MS) return hit.value
  const value = await personContactHistory(personId, [email])
  historyCache.set(personId, { at: Date.now(), value })
  return value
}

async function mapLimit<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++]!
      await fn(item)
    }
  })
  await Promise.all(workers)
}

function runs(): mongoose.mongo.Collection {
  const db = mongoose.connection.db
  if (!db) throw new Error('Database not connected')
  return db.collection(RUNS_COLLECTION)
}

/** Build the call list now and save it as the latest run. */
export async function runWhoToCall(
  input: Partial<Record<keyof WhoToCallCriteria, unknown>> = {},
  now = new Date(),
  opts: { save?: boolean } = {},
): Promise<WhoToCallResult> {
  const criteria = normalizeCriteria(input)
  const startedAt = new Date()
  const { active, engaged } = await siteCandidates(criteria, now)
  const toCheck = engaged.slice(0, criteria.maxLeads)

  const [dnc, ponds, users] = await Promise.all([
    doNotContactPondIds().catch(() => new Set<string>()),
    listPonds().catch((): Array<{ id: string; name: string }> => []),
    listUsers().catch((): Awaited<ReturnType<typeof listUsers>> => []),
  ])
  const pondName = new Map(ponds.map((p) => [p.id, p.name]))
  const agentName = new Map(users.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim() || u.email || u.id]))

  const summary = {
    activeOnSite: active,
    engaged: engaged.length,
    checked: toCheck.length,
    notInCrm: 0,
    doNotContact: 0,
    reachedRecently: 0,
    needCall: 0,
    lookupErrors: 0,
  }
  const leads: WhoToCallLead[] = []

  await mapLimit(toCheck, 3, async (cand) => {
    try {
      const person = await findPersonRoutingByEmail(cand.email)
      if (!person) {
        summary.notInCrm++
        return
      }
      if (person.pondId && dnc.has(person.pondId)) {
        summary.doNotContact++
        return
      }
      const history = await cachedHistory(person.id, cand.email)
      const contactAt = lastContactAt(history, criteria.contact)
      const daysQuiet = daysSince(contactAt, now)
      if (!needsCall(daysQuiet, criteria.quietDays)) {
        summary.reachedRecently++
        return
      }
      const phone = cand.phone || person.phone
      leads.push({
        email: cand.email,
        ...(cand.name ? { name: cand.name } : {}),
        ...(phone ? { phone } : {}),
        crmPersonId: person.id,
        ...(person.stage ? { stage: person.stage } : {}),
        ...(person.pondId ? { pond: pondName.get(person.pondId) || person.pondId } : {}),
        ...(person.assignedUserId ? { agent: agentName.get(person.assignedUserId) || person.assignedUserId } : {}),
        ...(cand.lastActivityAt ? { lastActivityAt: cand.lastActivityAt.toISOString() } : {}),
        engagement: cand.engagement,
        ...(history.lastCall ? { lastCall: history.lastCall.at } : {}),
        ...(history.lastText ? { lastText: history.lastText.at } : {}),
        ...(history.lastEmail ? { lastEmail: history.lastEmail.at } : {}),
        ...(contactAt ? { lastContactAt: contactAt } : {}),
        daysQuiet,
      })
    } catch (err) {
      summary.lookupErrors++
      logger.warn({ err, data: { email: cand.email } }, '[whoToCall] SureSend lookup failed')
    }
  })

  summary.needCall = leads.length
  leads.sort((a, b) => engagementScore(b.engagement) - engagementScore(a.engagement))
  const result: WhoToCallResult = {
    criteria,
    startedAt,
    finishedAt: new Date(),
    summary,
    byPond: countBy(leads, (l) => l.pond, 'No pond (assigned)'),
    byStage: countBy(leads, (l) => l.stage, 'No stage'),
    byAgent: countBy(leads, (l) => l.agent, 'Unassigned'),
    leads,
  }
  // A custom MCP run (leads_follow_up) is not saved: the latest saved run is
  // the daily list that CRM change previews check people against.
  if (opts.save !== false) await saveRun(result)
  return result
}

let runIndexReady = false
async function saveRun(result: WhoToCallResult): Promise<void> {
  if (!runIndexReady) {
    await runs().createIndex({ finishedAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 })
    runIndexReady = true
  }
  await runs().insertOne({ ...result })
}

/** The newest saved run, or null. */
export async function latestWhoToCall(): Promise<WhoToCallResult | null> {
  const doc = await runs().find({}).sort({ finishedAt: -1 }).limit(1).next()
  if (!doc) return null
  const { _id, ...rest } = doc
  return rest as unknown as WhoToCallResult
}

/** Lead rows from the newest run, keyed by SureSend person id (for CRM change previews). */
export async function latestLeadsById(): Promise<Map<string, WhoToCallLead>> {
  const run = await latestWhoToCall()
  return new Map((run?.leads || []).map((l) => [l.crmPersonId, l]))
}
