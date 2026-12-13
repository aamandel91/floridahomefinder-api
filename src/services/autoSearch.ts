/**
 * "Homes picked for you": a saved search FHF builds and keeps updating from
 * what a lead browses, including what they looked at before signing up.
 *
 * 1. The site logs listing and area-page views against the browser's
 *    anonymous visitor id (BrowseEvent).
 * 2. On sign-in the visitor id is added to SiteUser.browseVisitorIds, which
 *    ties all of that browser's history to the lead.
 * 3. refreshAutoSearch scores the history (autoSearchProfile.ts) and creates
 *    or updates ONE auto-managed site_digest search. Searches the lead made
 *    are never touched; once the lead edits the auto-search it is theirs.
 *
 * Creating and updating only happens with AUTO_SEARCH_LIVE=1; otherwise the
 * run is a dry run that reports what it would do.
 */
import { BrowseEventModel, type BrowseEventKind } from '../models/BrowseEvent.js'
import { SavedSearchModel } from '../models/SavedSearch.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { siteSavedSearchDigestService } from './instances.js'
import { savedSearchCriteriaKey } from './savedSearchCriteria.js'
import { trackLeadActivitySafe } from './leadActivity.js'
import {
  LOOKBACK_DAYS,
  buildAutoSearchFilters,
  describeAutoSearch,
  type BrowseRow,
} from './autoSearchProfile.js'

export const AUTO_SEARCH_NAME = 'Homes picked for you'
const MAX_VISITOR_IDS = 5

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

/** Listing facts the listing page sends with its view beacon. */
export type ListingSnapshotInput = {
  price?: unknown
  beds?: unknown
  baths?: unknown
  homeType?: unknown
  waterfront?: unknown
  city?: unknown
  neighborhood?: unknown
}

export function cleanListingSnapshot(input: ListingSnapshotInput | undefined) {
  if (!input || typeof input !== 'object') return null
  const homeType = ['condo', 'house', 'other'].includes(String(input.homeType))
    ? String(input.homeType)
    : undefined
  const price = num(input.price)
  return {
    price: price && price < 100_000_000 ? price : undefined,
    beds: num(input.beds),
    baths: num(input.baths),
    homeType,
    waterfront: typeof input.waterfront === 'boolean' ? input.waterfront : undefined,
    city: text(input.city),
    neighborhood: text(input.neighborhood),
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

export async function recordAreaBrowse(
  visitorId: string,
  input: { city?: unknown; neighborhood?: unknown; niche?: unknown },
  now = new Date(),
) {
  const city = text(input.city)
  if (!city) return
  const neighborhood = text(input.neighborhood)
  const niche = text(input.niche)
  const key = [city, neighborhood || '', niche || ''].join('|').toLowerCase()
  await upsertEvent(visitorId, 'area', key, { city, neighborhood, niche }, now)
}

/** Tie this browser's history (past and future) to the signed-in lead. */
export async function linkVisitorToUser(userId: string, visitorId: string): Promise<boolean> {
  const user = await SiteUserModel.findById(userId, { browseVisitorIds: 1 })
  if (!user) return false
  const ids = user.browseVisitorIds || []
  if (ids.includes(visitorId)) return false
  await SiteUserModel.updateOne(
    { _id: userId },
    { $set: { browseVisitorIds: [visitorId, ...ids].slice(0, MAX_VISITOR_IDS) } },
  )
  return true
}

export type AutoSearchResult = {
  userId: string
  action: 'created' | 'updated' | 'unchanged' | 'skipped'
  reason?: string
  summary?: string
  dryRun: boolean
}

export async function refreshAutoSearch(
  userId: string,
  { live = autoSearchLive(), now = new Date() }: { live?: boolean; now?: Date } = {},
): Promise<AutoSearchResult> {
  const base = { userId, dryRun: !live }
  const user = await SiteUserModel.findById(userId)
  if (!user) return { ...base, action: 'skipped', reason: 'no user' }
  if (user.autoSearchOptOut) return { ...base, action: 'skipped', reason: 'lead deleted auto-search' }
  const visitorIds = user.browseVisitorIds || []
  if (!visitorIds.length) return { ...base, action: 'skipped', reason: 'no browsing linked' }

  const since = new Date(now.getTime() - LOOKBACK_DAYS * 86_400_000)
  const rows = (await BrowseEventModel.find({
    visitorId: { $in: visitorIds },
    lastAt: { $gte: since },
  }).lean()) as unknown as BrowseRow[]
  const favorites = new Set(
    (user.favorites || [])
      .map((f) => (f as { mlsNumber?: string })?.mlsNumber)
      .filter((m): m is string => !!m),
  )
  const filters = buildAutoSearchFilters(rows, favorites, now)
  if (!filters) return { ...base, action: 'skipped', reason: 'not enough homes viewed yet' }
  const summary = describeAutoSearch(filters)

  const key = savedSearchCriteriaKey({ filters, polygons: [], mapBounds: undefined })
  const searches = await SavedSearchModel.find({ userId: user._id, deliveryMode: 'site_digest' })
  const auto = searches.find((s) => s.autoManaged)
  // Same criteria as a search the lead already has: nothing to add.
  if (searches.some((s) => !s.autoManaged && s.criteriaKey === key)) {
    return { ...base, action: 'skipped', reason: 'lead already has this search', summary }
  }

  if (!auto) {
    if (!live) return { ...base, action: 'created', summary }
    const created = await siteSavedSearchDigestService.create({
      email: user.email,
      userId: String(user._id),
      name: AUTO_SEARCH_NAME,
      filters,
    })
    await SavedSearchModel.updateOne({ _id: created.searchId }, { $set: { autoManaged: true } })
    await trackLeadActivitySafe({
      email: user.email,
      eventType: 'saved_search_created',
      ruusterEvent: 'lead.saved_search_created',
      note: {
        subject: `Auto-search created: ${AUTO_SEARCH_NAME}`,
        body: `FHF set this lead up on a daily new-listing email based on the homes and areas they browsed:\n\n${summary}\n\nIt updates itself as their browsing changes, until the lead edits it.`,
      },
      metadata: { searchId: created.searchId, searchName: AUTO_SEARCH_NAME, auto: true },
    })
    return { ...base, action: 'created', summary }
  }

  if (auto.criteriaKey === key) return { ...base, action: 'unchanged', summary }
  if (!live) return { ...base, action: 'updated', summary }
  await siteSavedSearchDigestService.update(
    String(auto._id),
    String(user._id),
    { criteria: { filters } },
    { auto: true },
  )
  return { ...base, action: 'updated', summary }
}

/** Nightly: refresh every lead whose linked browsers were active recently. */
export async function refreshRecentAutoSearches(
  { sinceHours = 48, limit = 2000, live = autoSearchLive() } = {},
): Promise<{ checked: number; created: number; updated: number; dryRun: boolean; samples: AutoSearchResult[] }> {
  const since = new Date(Date.now() - sinceHours * 3_600_000)
  const visitorIds = await BrowseEventModel.distinct('visitorId', { lastAt: { $gte: since } })
  const users = await SiteUserModel.find(
    { browseVisitorIds: { $in: visitorIds }, autoSearchOptOut: { $ne: true } },
    { _id: 1 },
  )
    .limit(limit)
    .lean()
  let created = 0
  let updated = 0
  const samples: AutoSearchResult[] = []
  for (const u of users) {
    const r = await refreshAutoSearch(String(u._id), { live })
    if (r.action === 'created') created++
    if (r.action === 'updated') updated++
    if ((r.action === 'created' || r.action === 'updated') && samples.length < 25) samples.push(r)
  }
  return { checked: users.length, created, updated, dryRun: !live, samples }
}
