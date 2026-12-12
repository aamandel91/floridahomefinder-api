import crypto from 'node:crypto'

import { LeadFieldSyncModel } from '../models/LeadFieldSync.js'
import { logger } from './instances.js'
import { fhfLeadProfileSource, type LeadProfile, type LeadProfileSource } from './leadProfile.js'
import {
  findPersonIdByEmail,
  listCustomFields,
  updatePersonCustomFields,
  type SureSendCustomFieldDef,
} from './suresend.js'

/**
 * "FHF | ..." SureSend custom fields — FHF's replacement for the
 * "Ruuster | ..." lead-activity fields.
 *
 * Activity call sites mark a lead dirty ({@link markLeadActivity}); the sync
 * job ({@link syncLeadFields}) rebuilds each dirty lead's profile and PUTs
 * only these custom fields. Fields are matched by LABEL against the account's
 * field list, so they must be created in SureSend first (the API cannot
 * create them); missing labels are skipped and reported.
 *
 * Writes happen only with `live: true` (LEAD_FIELD_SYNC_LIVE=1 for the
 * in-process cron). Dry runs return the payloads and change nothing.
 */

type FieldValue = string | number | Date | undefined

export const FHF_LEAD_FIELDS: Array<{ label: string; value: (p: LeadProfile) => FieldValue }> = [
  { label: 'FHF | Last Activity', value: (p) => p.lastActivityAt },
  { label: 'FHF | Last Activity Type', value: (p) => p.lastActivityType },
  { label: 'FHF | Last Viewed', value: (p) => p.lastViewed?.label },
  { label: 'FHF | Last Viewed Link', value: (p) => p.lastViewed?.url },
  { label: 'FHF | Total Views', value: (p) => p.totalViews },
  { label: 'FHF | Favorited Homes', value: (p) => p.favoritesCount },
  { label: 'FHF | Last Favorite', value: (p) => p.lastFavorite?.label },
  { label: 'FHF | Last Favorite Link', value: (p) => p.lastFavorite?.url },
  { label: 'FHF | Last Favorite Time', value: (p) => p.lastFavorite?.at },
  { label: 'FHF | Saved Searches', value: (p) => p.savedSearchCount },
  {
    label: 'FHF | Saved Search Links',
    value: (p) => (p.savedSearchLinks.length ? p.savedSearchLinks.join('\n') : undefined),
  },
  { label: 'FHF | Last Search', value: (p) => p.lastSearch?.label },
  { label: 'FHF | Last Search Link', value: (p) => p.lastSearch?.url },
  { label: 'FHF | Last Search Location', value: (p) => p.lastSearch?.location },
  { label: 'FHF | Email Last Opened', value: (p) => p.emailLastOpenedAt },
  { label: 'FHF | Email Last Clicked', value: (p) => p.emailLastClickedAt },
  { label: 'FHF | Email Alerts', value: (p) => p.emailAlerts },
  { label: 'FHF | Last Tour Request', value: (p) => p.lastTourRequest?.label },
  { label: 'FHF | Account Created', value: (p) => p.accountCreatedAt },
]

// ─── Pure helpers (unit-tested) ─────────────────────────────────────────────

const ET = 'America/New_York'

/** Date fields get YYYY-MM-DD (Eastern); text fields get a readable ET time. */
export function formatFieldValue(value: FieldValue, fieldType?: string): string | number | undefined {
  if (value === undefined || value === '') return undefined
  if (!(value instanceof Date)) return value
  if (fieldType && /date/i.test(fieldType)) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: ET }).format(value)
  }
  return `${new Intl.DateTimeFormat('en-US', {
    timeZone: ET,
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(value)} ET`
}

/** Label-keyed values for every FHF field that has data. */
export function profileFieldValues(
  profile: LeadProfile,
  types: Map<string, string | undefined> = new Map(),
): Record<string, string | number> {
  const out: Record<string, string | number> = {}
  for (const field of FHF_LEAD_FIELDS) {
    const v = formatFieldValue(field.value(profile), types.get(field.label))
    if (v !== undefined) out[field.label] = v
  }
  return out
}

/** Map label-keyed values to SureSend field keys; unknown labels are dropped. */
export function toCustomFieldKeys(
  values: Record<string, string | number>,
  defs: SureSendCustomFieldDef[],
): Record<string, string | number> {
  const keyByLabel = new Map(defs.map((d) => [d.label.trim(), d.key]))
  const out: Record<string, string | number> = {}
  for (const [label, v] of Object.entries(values)) {
    const key = keyByLabel.get(label)
    if (key) out[key] = v
  }
  return out
}

/** Activity type label for a Ruuster-parity event; null = not a lead action. */
export function activityTypeForEvent(ruusterEvent: string): string | null {
  switch (ruusterEvent) {
    case 'lead.login':
      return 'Visited the site'
    case 'lead.favorite':
      return 'Favorited a home'
    case 'lead.share':
      return 'Shared a home'
    case 'lead.saved_search_updated':
      return 'Updated a saved search'
    case 'lead.email_click':
      return 'Clicked an email'
    case 'homeowner_verified':
      return 'Verified home ownership'
    default:
      // repeat_view is covered by the view itself; email_open is too noisy
      // (mail clients prefetch pixels); tag changes are not lead actions.
      return null
  }
}

// ─── Marking activity ───────────────────────────────────────────────────────

export type LeadActivityMark = {
  type?: string
  emailOpened?: boolean
  emailClicked?: boolean
  tourRequest?: string
}

/** Record that a lead did something. Never throws. */
export async function markLeadActivity(rawEmail: string, mark: LeadActivityMark = {}): Promise<void> {
  const email = rawEmail.trim().toLowerCase()
  if (!email) return
  const now = new Date()
  const set: Record<string, unknown> = { dirty: true }
  if (mark.type) {
    set.lastActivityAt = now
    set.lastActivityType = mark.type
  }
  if (mark.emailOpened) set.emailLastOpenedAt = now
  if (mark.emailClicked) set.emailLastClickedAt = now
  if (mark.tourRequest) set.lastTourRequest = { label: mark.tourRequest, at: now }
  try {
    await LeadFieldSyncModel.updateOne({ email }, { $set: set }, { upsert: true })
  } catch (err) {
    logger.warn({ err, data: { email } }, '[LeadFields] markLeadActivity failed')
  }
}

/** Mark from a lead-activity event (called by trackLeadActivity). */
export function markFromRuusterEvent(email: string, ruusterEvent: string): Promise<void> {
  const type = activityTypeForEvent(ruusterEvent)
  if (ruusterEvent === 'lead.email_open') return markLeadActivity(email, { emailOpened: true })
  if (!type) return Promise.resolve()
  return markLeadActivity(email, {
    type,
    ...(ruusterEvent === 'lead.email_click' ? { emailClicked: true } : {}),
  })
}

// ─── Sync job ───────────────────────────────────────────────────────────────

export type LeadFieldSyncResult = {
  live: boolean
  candidates: number
  written: number
  unchanged: number
  noPerson: number
  failed: number
  missingFields: string[]
  samples: Array<{ email: string; fields: Record<string, string | number> }>
}

const MAX_CONSECUTIVE_FAILURES = 5 // SureSend pauses the token at 20
const WRITE_SPACING_MS = 250 // keeps a run well under 300 req/min

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function syncLeadFields(options: {
  live: boolean
  limit?: number
  emails?: string[]
  source?: LeadProfileSource
}): Promise<LeadFieldSyncResult> {
  const source = options.source ?? fhfLeadProfileSource
  const limit = Math.min(Math.max(options.limit ?? 100, 1), 500)
  const defs = await listCustomFields()
  const defLabels = new Set(defs.map((d) => d.label.trim()))
  const types = new Map(defs.map((d) => [d.label.trim(), d.type]))
  const missingFields = FHF_LEAD_FIELDS.map((f) => f.label).filter((l) => !defLabels.has(l))

  const docs = options.emails?.length
    ? await LeadFieldSyncModel.find({
        email: { $in: options.emails.map((e) => e.trim().toLowerCase()) },
      }).lean()
    : await LeadFieldSyncModel.find({ dirty: true }).sort({ updatedAt: 1 }).limit(limit).lean()
  // Explicit emails with no state doc yet (e.g. dry run on an older lead).
  const emails = options.emails?.length
    ? options.emails.map((e) => e.trim().toLowerCase())
    : docs.map((d) => d.email)
  const docByEmail = new Map(docs.map((d) => [d.email, d]))

  const result: LeadFieldSyncResult = {
    live: options.live,
    candidates: emails.length,
    written: 0,
    unchanged: 0,
    noPerson: 0,
    failed: 0,
    missingFields,
    samples: [],
  }
  if (options.live && missingFields.length === FHF_LEAD_FIELDS.length) {
    logger.warn('[LeadFields] No "FHF | ..." fields exist in SureSend yet — nothing written')
    return result
  }

  let consecutiveFailures = 0
  for (const email of emails) {
    const profile = await source.load(email)
    if (!profile) continue
    const labelled = profileFieldValues(profile, types)
    if (result.samples.length < 25) result.samples.push({ email, fields: labelled })
    if (!options.live) continue

    const customFields = toCustomFieldKeys(labelled, defs)
    const hash = crypto.createHash('sha1').update(JSON.stringify(customFields)).digest('hex')
    const doc = docByEmail.get(email)
    if (doc?.lastPayloadHash === hash) {
      result.unchanged++
      await LeadFieldSyncModel.updateOne({ email }, { $set: { dirty: false } })
      continue
    }

    try {
      const personId = doc?.personId || (await findPersonIdByEmail(email))
      if (!personId) {
        result.noPerson++
        await LeadFieldSyncModel.updateOne({ email }, { $set: { dirty: false } }, { upsert: true })
        continue
      }
      if (Object.keys(customFields).length) {
        await updatePersonCustomFields(personId, customFields)
      }
      await LeadFieldSyncModel.updateOne(
        { email },
        { $set: { dirty: false, personId, lastPayloadHash: hash, syncedAt: new Date() } },
        { upsert: true },
      )
      result.written++
      consecutiveFailures = 0
    } catch (err) {
      result.failed++
      consecutiveFailures++
      logger.warn({ err, data: { email } }, '[LeadFields] SureSend field update failed')
      if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        logger.error('[LeadFields] Stopping run after repeated SureSend failures')
        break
      }
    }
    await sleep(WRITE_SPACING_MS)
  }
  return result
}

/** Mark every site user dirty so the next runs fill fields for existing leads. */
export async function queueAllSiteUsers(): Promise<number> {
  const { SiteUserModel } = await import('../models/SiteUser.js')
  let queued = 0
  for await (const user of SiteUserModel.find().select('email').lean().cursor()) {
    if (!user.email) continue
    await LeadFieldSyncModel.updateOne(
      { email: user.email.toLowerCase() },
      { $set: { dirty: true } },
      { upsert: true },
    )
    queued++
  }
  return queued
}
