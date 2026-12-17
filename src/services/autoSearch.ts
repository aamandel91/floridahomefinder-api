/**
 * "Homes picked for you": a saved search FHF builds and keeps updating from
 * what a lead browses, including what they looked at before signing up.
 * Follows the "Saved Search Email Tracking & Auto Search Alerts" SOW, Phase 2
 * (Engine SOW Workstream C fills in numbers Phase 2 leaves open).
 *
 * 1. The site logs listing, search and area-page views against the
 *    browser's anonymous visitor id (BrowseEvent).
 * 2. On sign-in the visitor id is added to SiteUser.browseVisitorIds, which
 *    ties that browser's history to the lead. On registration the page they
 *    were on is kept as the seed for their first search.
 * 3. refreshAutoSearch builds the criteria (autoSearchProfile.ts) and creates
 *    or updates ONE auto-managed site_digest search. It runs alongside the
 *    lead's and agents' own searches; when several are due together they go
 *    out as one combined email, each home once. Searches the lead or agent
 *    made are never touched.
 *
 * Creating, updating, pausing and resuming only happen with
 * AUTO_SEARCH_LIVE=1; otherwise the run is a dry run that reports what it
 * would do.
 */
import { BrowseEventModel, type BrowseEventKind } from '../models/BrowseEvent.js'
import { SavedSearchModel, type ISavedSearch } from '../models/SavedSearch.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { siteSavedSearchDigestService } from './instances.js'
import { savedSearchCriteriaKey } from './savedSearchCriteria.js'
import { trackLeadActivitySafe } from './leadActivity.js'
import { personHasTag } from './suresend.js'
import { hiddenFor, hiddenHomeNudges } from './hiddenHomes.js'
import {
  RULES,
  autoSearchTag,
  buildFromActivity,
  describeAutoSearch,
  isMeaningfulChange,
  roundPriceDown,
  roundPriceUp,
  seedFromListing,
  seedFromPage,
  type AutoSearchFilters,
  type AutoSearchResultShape,
  type BrowseRow,
} from './autoSearchProfile.js'

export const AUTO_SEARCH_NAME = 'Homes picked for you'
const MAX_VISITOR_IDS = 5
const MAX_HISTORY = 20
/** A sign-in this soon after account creation is the registration. */
const REGISTRATION_WINDOW_MS = 30 * 60 * 1000
/** Engine SOW C2 volume check: aim for 3 to 25 new matches a week. */
const WEEKLY_MIN = 1
const WEEKLY_MAX = 25

export function autoSearchLive(): boolean {
  return process.env['AUTO_SEARCH_LIVE'] === '1'
}

function easternDay(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

function num(v: unknown): number | undefined {
  const n = typeof v === 'string' ? parseFloat(v) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

function text(v: unknown, max = 80): string | undefined {
  if (typeof v !== 'string') return undefined
  const t = v.trim().replace(/\s+/g, ' ')
  return t ? t.slice(0, max) : undefined
}

function bool(v: unknown): boolean | undefined {
  return typeof v === 'boolean' ? v : undefined
}

function zip(v: unknown): string | undefined {
  const t = text(v, 10)
  return t && /^\d{5}$/.test(t) ? t : undefined
}

/** Listing facts the listing page sends with its view beacon. */
export type ListingSnapshotInput = Record<string, unknown>

export function cleanListingSnapshot(input: ListingSnapshotInput | undefined) {
  if (!input || typeof input !== 'object') return null
  const homeType = ['house', 'condo', 'townhouse', 'villa', 'other'].includes(String(input['homeType']))
    ? String(input['homeType'])
    : undefined
  const price = num(input['price'])
  return {
    price: price && price < 100_000_000 ? price : undefined,
    beds: num(input['beds']),
    baths: num(input['baths']),
    homeType,
    waterfront: bool(input['waterfront']),
    pool: bool(input['pool']),
    gated: bool(input['gated']),
    golf: bool(input['golf']),
    membership: bool(input['membership']),
    senior: bool(input['senior']),
    city: text(input['city']),
    neighborhood: text(input['neighborhood']),
    zip: zip(input['zip']),
  }
}

async function upsertEvent(
  visitorId: string,
  kind: BrowseEventKind,
  key: string,
  fields: Record<string, unknown>,
  now: Date,
) {
  const set: Record<string, unknown> = { lastAt: now }
  for (const [k, v] of Object.entries(fields)) if (v !== undefined) set[k] = v
  await BrowseEventModel.updateOne(
    { visitorId, kind, key, day: easternDay(now) },
    { $set: set, $inc: { count: 1 } },
    { upsert: true },
  )
}

export async function recordListingBrowse(
  visitorId: string,
  mlsNumber: string,
  snapshot: ListingSnapshotInput | undefined,
  now = new Date(),
) {
  const clean = cleanListingSnapshot(snapshot)
  if (!clean) return
  await upsertEvent(visitorId, 'listing', mlsNumber, clean, now)
}

export async function recordAreaBrowse(visitorId: string, input: Record<string, unknown>, now = new Date()) {
  const city = text(input['city'])
  if (!city) return
  const neighborhood = text(input['neighborhood'])
  const niche = text(input['niche'])
  const z = zip(input['zip'])
  const key = [city, neighborhood || '', z || '', niche || ''].join('|').toLowerCase()
  await upsertEvent(visitorId, 'area', key, { city, neighborhood, zip: z, niche }, now)
}

/** A search the visitor ran on the search page (location + main filters). */
export async function recordSearchBrowse(visitorId: string, input: Record<string, unknown>, now = new Date()) {
  const rawCities = Array.isArray(input['cities']) ? input['cities'] : []
  const cities = rawCities.map((c) => text(c)).filter((c): c is string => !!c).slice(0, 5)
  const neighborhood = text(input['neighborhood'])
  const z = zip(input['zip'])
  if (!cities.length && !z) return // only searches with a location count
  const fields = {
    cities,
    neighborhood,
    zip: z,
    minPrice: num(input['minPrice']),
    maxPrice: num(input['maxPrice']),
    minBeds: num(input['minBeds']),
  }
  const key = JSON.stringify([cities, neighborhood, z, fields.minPrice, fields.maxPrice, fields.minBeds])
  await upsertEvent(visitorId, 'search', key.slice(0, 300), fields, now)
}

/**
 * Tie this browser's history (past and future) to the signed-in lead. On
 * the sign-in that IS the registration, the page they were on becomes the
 * seed for their first search.
 */
export async function linkVisitorToUser(userId: string, visitorId: string, now = new Date()): Promise<boolean> {
  const user = await SiteUserModel.findById(userId, { browseVisitorIds: 1, createdAt: 1, autoSearchSeed: 1 })
  if (!user) return false
  const ids = user.browseVisitorIds || []
  const set: Record<string, unknown> = {}
  if (!ids.includes(visitorId)) set['browseVisitorIds'] = [visitorId, ...ids].slice(0, MAX_VISITOR_IDS)
  const justRegistered =
    !user.autoSearchSeed &&
    !!user.createdAt &&
    now.getTime() - new Date(user.createdAt).getTime() <= REGISTRATION_WINDOW_MS
  if (justRegistered) {
    const latest = await BrowseEventModel.findOne({ visitorId }).sort({ lastAt: -1 }).lean()
    if (latest) set['autoSearchSeed'] = latest
  }
  if (!Object.keys(set).length) return false
  await SiteUserModel.updateOne({ _id: userId }, { $set: set })
  return true
}

/** Engine SOW C2 volume check: aim for 3–25 new matches a week, max 3 rounds. */
async function tuneVolume(filters: AutoSearchFilters, reasons: string[]): Promise<AutoSearchFilters> {
  let f = { ...filters }
  for (let round = 0; round < 3; round++) {
    const perWeek = (await siteSavedSearchDigestService.countNewMatches(f, 30)) / (30 / 7)
    if (perWeek > WEEKLY_MAX) {
      if ((f.city?.length || 0) >= 3 && !f.neighborhood) {
        f = { ...f, city: f.city!.slice(0, 2) }
        reasons.push('Volume: dropped the third city (too many new listings a week)')
      } else if (f.minPrice && f.maxPrice) {
        const pad = (f.maxPrice - f.minPrice) * 0.1
        f = { ...f, minPrice: roundPriceDown(f.minPrice + pad), maxPrice: roundPriceUp(f.maxPrice - pad) }
        reasons.push('Volume: narrowed the price band (too many new listings a week)')
      } else break
    } else if (perWeek < WEEKLY_MIN) {
      const next: AutoSearchFilters = { ...f }
      delete next.maxBeds
      if (f.minPrice) next.minPrice = roundPriceDown(f.minPrice * 0.9)
      if (f.maxPrice) next.maxPrice = roundPriceUp(f.maxPrice * 1.1)
      if (JSON.stringify(next) === JSON.stringify(f)) break
      f = next
      reasons.push('Volume: widened the price band (too few new listings a week)')
    } else break
  }
  return f
}

export type AutoSearchResult = {
  userId: string
  action: 'created' | 'updated' | 'paused' | 'resumed' | 'unchanged' | 'skipped'
  reason?: string
  summary?: string
  reasons?: string[]
  dryRun: boolean
}

export async function refreshAutoSearch(
  userId: string,
  {
    live = autoSearchLive(),
    now = new Date(),
    hasTag = personHasTag,
  }: { live?: boolean; now?: Date; hasTag?: (email: string, tag: string) => Promise<boolean | undefined> } = {},
): Promise<AutoSearchResult> {
  const base = { userId, dryRun: !live }
  const user = await SiteUserModel.findById(userId)
  if (!user) return { ...base, action: 'skipped', reason: 'no user' }
  if (!user.email || !/@/.test(user.email)) return { ...base, action: 'skipped', reason: 'no valid email' }
  if (user.autoSearchOptOut) return { ...base, action: 'skipped', reason: 'lead stopped their auto-search' }

  const searches = await SavedSearchModel.find({ userId: user._id })
  const auto = searches.find((s) => s.autoManaged && s.deliveryMode === 'site_digest')
  // Runs alongside the lead's and agents' own searches (Andy 2026-12-17,
  // Sierra webinar): when several are due together the lead gets one
  // combined email with each home once (siteSavedSearchDigest). Before, a
  // saved search paused this one; those pauses resume below.

  // Only leads with the SureSend tag get an auto-search.
  let tagged: boolean | undefined
  try {
    tagged = await hasTag(user.email, autoSearchTag())
  } catch {
    return { ...base, action: 'skipped', reason: 'SureSend tag lookup failed' }
  }
  if (!tagged) {
    if (auto && auto.deliveryStatus === 'active') {
      if (live) {
        await SavedSearchModel.updateOne(
          { _id: auto._id },
          { $set: { deliveryStatus: 'paused', autoPausedReason: 'no_tag' } },
        )
      }
      return { ...base, action: 'paused', reason: `no "${autoSearchTag()}" tag` }
    }
    return { ...base, action: 'skipped', reason: `no "${autoSearchTag()}" tag` }
  }

  // It resumes only when the saved searches went away without the lead
  // stopping one themselves.
  if (user.autoSearchHeld) return { ...base, action: 'skipped', reason: 'lead stopped their own search' }
  if (auto?.autoPausedReason === 'saved_search' || auto?.autoPausedReason === 'no_tag') {
    if (live) {
      await SavedSearchModel.updateOne(
        { _id: auto._id },
        { $set: { deliveryStatus: 'active' }, $unset: { autoPausedReason: 1 } },
      )
    }
    return { ...base, action: 'resumed' }
  }

  // ---- Criteria ----
  const visitorIds = user.browseVisitorIds || []
  const since = new Date(now.getTime() - RULES.lookbackDays * 86_400_000)
  // "Not for me" homes don't count as views; their reasons nudge the result.
  const hidden = await hiddenFor(visitorIds)
  const hiddenMls = new Set(hidden.map((h) => h.mlsNumber))
  const rows = visitorIds.length
    ? ((await BrowseEventModel.find({ visitorId: { $in: visitorIds }, lastAt: { $gte: since } }).lean()) as unknown as BrowseRow[]).filter(
        (r) => !(r.kind === 'listing' && hiddenMls.has(r.key)),
      )
    : []
  const favorites = new Map<string, Date>()
  for (const fav of user.favorites || []) {
    const f = fav as { mlsNumber?: string; savedAt?: string | Date }
    if (f?.mlsNumber && !hiddenMls.has(f.mlsNumber)) favorites.set(f.mlsNumber, f.savedAt ? new Date(f.savedAt) : now)
  }
  const listingRows = rows.filter((r) => r.kind === 'listing')
  const listingKeys = new Set(listingRows.map((r) => r.key))
  const searchCount = rows.filter((r) => r.kind === 'search').length

  let built: AutoSearchResultShape | null = null
  if (!auto) {
    // First search, in Phase 2's order: the page they registered on, else
    // the listing they viewed, else their activity. One view is enough.
    const seed = user.autoSearchSeed as BrowseRow | undefined
    if (seed) built = seedFromPage(seed)
    if (!built && listingKeys.size === 1 && !searchCount) {
      const only = [...listingRows].sort((a, b) => +new Date(b.lastAt) - +new Date(a.lastAt))[0]
      if (only) built = seedFromListing(only)
    }
    if (!built) built = buildFromActivity(rows, favorites, now)
  } else if (listingKeys.size >= 2 || searchCount) {
    // Widen and refine from activity once there's more than the seed.
    built = buildFromActivity(rows, favorites, now)
  }
  if (!built && auto && hidden.length) {
    // No new views, but a new "Not for me" reason can still move it.
    built = { filters: { ...(auto.filters as AutoSearchFilters) }, reasons: [...(auto.autoReasons || [])], basis: (auto.autoBasis as AutoSearchResultShape['basis']) || 'activity' }
  }
  if (!built) {
    return { ...base, action: auto ? 'unchanged' : 'skipped', reason: auto ? 'no new activity' : 'no activity yet' }
  }
  if (hidden.length) {
    const nudged = hiddenHomeNudges(built.filters, hidden)
    built = { ...built, filters: nudged.filters, reasons: [...built.reasons.filter((r) => !r.startsWith('Not for me:')), ...nudged.reasons] }
  }

  if (auto) {
    const current = (auto.filters || {}) as AutoSearchFilters
    if (!isMeaningfulChange(current, built.filters)) {
      return { ...base, action: 'unchanged', summary: describeAutoSearch(current) }
    }
    // Engine SOW C4: at most one applied change per lead per 24 hours.
    if (auto.autoUpdatedAt && now.getTime() - new Date(auto.autoUpdatedAt).getTime() < 86_400_000) {
      return { ...base, action: 'unchanged', reason: 'changed in the last 24h', summary: describeAutoSearch(current) }
    }
  }

  const reasons = [...built.reasons]
  const filters = live ? await tuneVolume(built.filters, reasons) : built.filters
  const summary = describeAutoSearch(filters)
  const key = savedSearchCriteriaKey({ filters, polygons: [], mapBounds: undefined })
  if (searches.some((s) => !s.autoManaged && s.criteriaKey === key)) {
    return { ...base, action: 'skipped', reason: 'lead already has this search', summary }
  }
  if (!live) return { ...base, action: auto ? 'updated' : 'created', summary, reasons }

  const historyEntry = { at: now, filters, reasons }
  if (!auto) {
    const created = await siteSavedSearchDigestService.create({
      email: user.email,
      userId: String(user._id),
      name: AUTO_SEARCH_NAME,
      filters,
      // New listings only, as before; no first email of current matches.
      firstEmail: false,
    })
    await SavedSearchModel.updateOne(
      { _id: created.searchId },
      {
        $set: {
          autoManaged: true,
          autoReasons: reasons,
          autoBasis: built.basis,
          autoUpdatedAt: now,
          autoHistory: [historyEntry],
        },
      },
    )
    await trackLeadActivitySafe({
      email: user.email,
      eventType: 'smart_search_created',
      ruusterEvent: 'lead.saved_search_created',
      note: {
        subject: `Auto-search created: ${AUTO_SEARCH_NAME}`,
        body: `FHF set this lead up on a daily new-listing email: ${summary}.\n\nWhy:\n${reasons.map((r) => `• ${r}`).join('\n')}\n\nIt runs alongside any search the lead or an agent saves (one combined email when they're due together), and stops when the lead edits or stops it.`,
      },
      metadata: { searchId: created.searchId, searchName: AUTO_SEARCH_NAME, auto: true, basis: built.basis },
    })
    return { ...base, action: 'created', summary, reasons }
  }

  await siteSavedSearchDigestService.update(
    String(auto._id),
    String(user._id),
    { criteria: { filters } },
    { auto: true, reasons },
  )
  await SavedSearchModel.updateOne(
    { _id: auto._id },
    {
      $set: {
        autoReasons: reasons,
        autoBasis: built.basis,
        autoUpdatedAt: now,
        autoHistory: [...(auto.autoHistory || []), historyEntry].slice(-MAX_HISTORY),
      },
    },
  )
  return { ...base, action: 'updated', summary, reasons }
}

/** Nightly: refresh every lead whose linked browsers were active recently. */
export async function refreshRecentAutoSearches({
  sinceHours = 48,
  limit = 2000,
  live = autoSearchLive(),
} = {}): Promise<{
  checked: number
  created: number
  updated: number
  paused: number
  resumed: number
  dryRun: boolean
  samples: AutoSearchResult[]
}> {
  const since = new Date(Date.now() - sinceHours * 3_600_000)
  const visitorIds = await BrowseEventModel.distinct('visitorId', { lastAt: { $gte: since } })
  // Also leads whose saved searches changed (an agent's new or deleted
  // search pauses or resumes the auto-search).
  const searchUserIds = await SavedSearchModel.distinct('userId', { updatedAt: { $gte: since } })
  const users = await SiteUserModel.find(
    {
      $or: [{ browseVisitorIds: { $in: visitorIds } }, { _id: { $in: searchUserIds } }],
      autoSearchOptOut: { $ne: true },
    },
    { _id: 1 },
  )
    .limit(limit)
    .lean()
  const counts = { created: 0, updated: 0, paused: 0, resumed: 0 }
  const samples: AutoSearchResult[] = []
  for (const u of users) {
    const r = await refreshAutoSearch(String(u._id), { live })
    if (r.action in counts) counts[r.action as keyof typeof counts]++
    if (r.action !== 'skipped' && r.action !== 'unchanged' && samples.length < 25) samples.push(r)
  }
  return { checked: users.length, ...counts, dryRun: !live, samples }
}
