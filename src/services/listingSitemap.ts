/**
 * Active-listing pages for /sitemap-listings.xml.
 *
 * Calls Repliers directly (not /listings/search) so the MLS inquiry cap of
 * 2,500 does not truncate the sitemap. Segments stay under the ~10,000
 * result window — see listingSitemapPlan.ts.
 *
 * Repliers ignores resultsPerPage above 100 (`pageSize` comes back 100 and
 * `pageNum` advances in those 100-row pages). Asking for 500 and then
 * stopping after ceil(count/500) pages walked only the first fifth of each
 * segment, so a "page of 500" held about 100 rows and the index still
 * advertised the full count.
 *
 * Sale, public-display, address-display, and street-number filters are in the
 * query. Hidden-address listings are excluded: their legacy
 * `/listing/<mlsNumber>` URL redirects to the noindex `/property/<mlsNumber>`.
 *
 * Paging is over a stable sort key (SEO-47): upstream `createdOnAsc` has
 * bulk-import ties with no unique tiebreaker, so slicing the Repliers stream
 * per sitemap page reordered ties between requests and emitted 11–19
 * duplicate slugs per run, while the per-process `emittedPaths` guard made
 * the winner depend on crawl order/instance. Instead the filtered inventory
 * is collected once (bounded concurrency, singleflight, cached with the
 * plan), deduped globally by address slug (the Active listing wins), sorted
 * by (canonical path, mlsNumber), and pages are slices of that list — so
 * pages cannot overlap, and under crawler load only the first request pays
 * the upstream walk while the rest serve from memory.
 */

/** Repliers will not return more than this many listings per search page. */
const REPLIERS_PAGE_SIZE = 100
const SITEMAP_PAGE_MAX = 500
const SOLD_PAGE_MAX = 10_000

import { applyClubCommunityScope } from '../lib/clubCommunityScope.js'
import { SOUTH_FL_MAP } from '../lib/polygonSearch.js'
import { tenant } from '../config/tenant.config.js'
import { RplSortBy, RplStandardStatus, RplType, RplYesNo } from '../types/repliers.js'
import { repliersListings } from './instances.js'
import {
  maxSegmentCount,
  sitemapStatusParams,
  partitionListingSitemap,
  sitemapPageCount,
  type AggregateBucket,
  type ListingSitemapSegment,
  type SegmentFilter,
} from './listingSitemapPlan.js'
import {
  collectSitemapRows,
  listingSitemapPath,
  sitemapActiveScore,
  sitemapLastmod,
  type ListingSitemapRow,
  type RankedSitemapRow,
} from './listingSitemapRows.js'
import { applySellerFlagsToListing, isIdxWithheld } from './scrubber/sellerFlags.js'
import { isSoldListing } from './scrubber/soldGate.js'
import { isPhotoHidden } from './hiddenListingPhotos.js'
import { StaleOnFailureCache } from './staleOnFailureCache.js'
import { runAsBackground } from '../lib/repliersContext.js'
import { ApiError } from '../lib/errors.js'

/**
 * The inventory walk is ~545 Repliers pages. Six at a time ran into Repliers'
 * rate limit (429, Retry-After 60) and one 429 aborts the walk, so pages go
 * one at a time with a pause: about 2 per second, a few minutes in all.
 */
const WALK_PAGE_GAP_MS = 400

export type { ListingSitemapRow } from './listingSitemapRows.js'

const PLAN_TTL_MS = 15 * 60 * 1000
/** Sold inventory changes slowly; rebuild it once a day to spare Repliers. */
const SOLD_TTL_MS = 24 * 60 * 60 * 1000
/**
 * Rebuild the active inventory (the ~545-page walk) at most every 3 hours.
 * At the plan's 15 minutes, crawler and cron reads re-walked it several times
 * an hour, which Repliers flagged as the hourly POST /listings bursts.
 */
const ACTIVE_INVENTORY_TTL_MS = 3 * 60 * 60 * 1000

const LISTING_FIELDS = [
  'mlsNumber',
  'updatedOn',
  'soldDate',
  'address.streetNumber',
  'address.streetDirectionPrefix',
  'address.streetDirection',
  'address.streetName',
  'address.streetSuffix',
  'address.unitNumber',
  'address.city',
  'address.state',
  'address.zip',
  'address.neighborhood',
  'soldPrice',
  'status',
  'standardStatus',
  'permissions.displayPublic',
  'permissions.displayAddressOnInternet',
  'permissions.displayInternetEntireListing',
  'images[5]',
  'raw.DelayedMarketingYN',
  'raw.InternetEntireListingDisplayYN',
  'raw.InternetAddressDisplayYN',
  'agents.agentId',
].join(',')

export type ListingSitemapPage = {
  total: number
  pages: number
  entries: ListingSitemapRow[]
}

/** Repliers status filter for one walk (see sitemapStatusParams). */
type StatusParams = Record<string, unknown>

type Plan = {
  segments: ListingSitemapSegment[]
  total: number
  pages: number
  pageSize: number
}

// Keyed by sitemap (active / sold, type, boards) so the active and sold
// sitemaps do not evict each other's cached plan and inventory.
const planCache = new Map<string, { expiresAt: number; plan: Plan }>()
const planInflight = new Map<string, Promise<Plan>>()
// A failed walk keeps serving the last good inventory and waits 5 minutes
// before walking again (see staleOnFailureCache.ts).
const inventoryCache = new StaleOnFailureCache<ListingSitemapRow[]>(5 * 60 * 1000)
/** Test hook. Active plans/inventory are cached in-process for 15 minutes, sold for 24 hours. */
export function resetListingSitemapPlanCache(): void {
  planCache.clear()
  planInflight.clear()
  inventoryCache.clear()
}

function bucketCount(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (value && typeof value === 'object' && 'count' in value) {
    const count = (value as { count?: unknown }).count
    if (typeof count === 'number' && Number.isFinite(count)) return count
  }
  return 0
}

function readAggregate(result: unknown, field: 'city' | 'zip'): AggregateBucket[] {
  const aggregates = (result as { aggregates?: Record<string, unknown> } | null)?.aggregates
  if (!aggregates) return []
  const address = aggregates['address'] as Record<string, unknown> | undefined
  const raw =
    (field === 'city' ? address?.['city'] : address?.['zip']) ??
    aggregates[field === 'city' ? 'address.city' : 'address.zip']
  if (!raw || typeof raw !== 'object') return []
  return Object.entries(raw as Record<string, unknown>)
    .map(([key, value]) => ({ key: key.trim(), count: bucketCount(value) }))
    .filter((bucket) => bucket.key.length > 0 && bucket.count > 0)
    .sort((a, b) => a.key.localeCompare(b.key))
}

function applySegment(params: Record<string, unknown>, segment: SegmentFilter): void {
  params['boardId'] = [segment.boardId]
  const cities = segment.cities?.length ? segment.cities : segment.city ? [segment.city] : undefined
  if (cities?.length) params['city'] = cities
  if (segment.zips?.length) params['zip'] = segment.zips
  if (segment.minPrice != null) params['minPrice'] = segment.minPrice
  if (segment.maxPrice != null) params['maxPrice'] = segment.maxPrice
}

function isClosedWalk(status: StatusParams): boolean {
  const std = status['standardStatus']
  return Array.isArray(std) && std.includes(RplStandardStatus.Closed)
}

async function repliersSearch(
  segment: SegmentFilter,
  extra: Record<string, unknown>,
  listingType: RplType,
  status: StatusParams,
): Promise<Record<string, unknown>> {
  // The MLS marks about 2 in 3 closed sales displayPublic N (2026-12-17: 30,158
  // of 90,613 sales in 12 months were Y), yet every sold home has a public page
  // (scrubber: sold listings are public; only the address flag counts). So the
  // sold walk does not filter on displayPublic, or the sold sitemap misses most
  // sales. Active listings keep the filter.
  const sold = isClosedWalk(status)
  const params: Record<string, unknown> = {
    ...status,
    type: [listingType],
    ...(sold ? {} : { displayPublic: RplYesNo.Y, displayInternetEntireListing: RplYesNo.Y }),
    // Hidden-address listings have no indexable URL (see header) — exclude
    // them in the query so `total`/segment counts match emitted URLs.
    displayAddressOnInternet: RplYesNo.Y,
    // Require a street number in the query so blank-address rows are not
    // paged in and then discarded. City/state/zip completeness is checked
    // on the row, because Repliers has no "has city" filter.
    minStreetNumber: 1,
    map: SOUTH_FL_MAP,
    ...extra,
  }
  applySegment(params, segment)
  if (tenant.siteScope.listingFilter === 'club-communities-only') {
    await applyClubCommunityScope(params as { neighborhood?: string[] })
  }
  return repliersListings.search(
    params as Parameters<typeof repliersListings.search>[0],
    true,
  ) as Promise<Record<string, unknown>>
}

async function countSegment(segment: SegmentFilter, listingType: RplType, status: StatusParams): Promise<number> {
  const result = await repliersSearch(
    segment,
    {
      listings: false,
      resultsPerPage: 1,
      pageNum: 1,
    },
    listingType,
    status,
  )
  return Number(result['count']) || 0
}

async function aggregateSegment(
  field: 'city' | 'zip',
  segment: SegmentFilter,
  listingType: RplType,
  status: StatusParams,
): Promise<AggregateBucket[]> {
  const result = await repliersSearch(
    segment,
    {
      listings: false,
      aggregates: field === 'city' ? 'address.city' : 'address.zip',
      resultsPerPage: 1,
      pageNum: 1,
    },
    listingType,
    status,
  )
  return readAggregate(result, field)
}

async function buildPlan(
  boardIds: number[],
  pageSize: number,
  listingType: RplType,
  status: StatusParams,
): Promise<Plan> {
  const started = Date.now()
  const segmentMax = maxSegmentCount(pageSize)
  const segments = await partitionListingSitemap({
    boardIds,
    segmentMax,
    aggregate: (field, segment) => aggregateSegment(field, segment, listingType, status),
    count: (segment) => countSegment(segment, listingType, status),
  })
  const total = segments.reduce((sum, segment) => sum + segment.count, 0)
  const pages = sitemapPageCount(segments, pageSize)
  console.log(
    '[listings:sitemap] plan',
    JSON.stringify({
      boards: boardIds,
      type: listingType,
      status,
      segments: segments.length,
      total,
      pages,
      pageSize,
      segmentMax,
      ms: Date.now() - started,
    }),
  )
  return { segments, total, pages, pageSize }
}

async function getPlan(
  boardIds: number[],
  pageSize: number,
  listingType: RplType,
  sold: boolean,
): Promise<Plan> {
  const key = `${sold ? 'sold' : 'active'}:${listingType}:${pageSize}:${[...boardIds].sort((a, b) => a - b).join(',')}`
  const cached = planCache.get(key)
  if (cached && cached.expiresAt > Date.now()) return cached.plan
  const inflight = planInflight.get(key)
  if (inflight) return inflight

  const promise = buildPlan(boardIds, pageSize, listingType, sitemapStatusParams(sold))
    .then((plan) => {
      planCache.set(key, { expiresAt: Date.now() + (sold ? SOLD_TTL_MS : PLAN_TTL_MS), plan })
      return plan
    })
    .finally(() => {
      if (planInflight.get(key) === promise) planInflight.delete(key)
    })
  planInflight.set(key, promise)
  return promise
}

function addressField(address: Record<string, unknown> | undefined, key: string): string | undefined {
  const value = address?.[key]
  if (value == null || value === '') return undefined
  return String(value)
}

function toRow(listing: Record<string, unknown>): ListingSitemapRow | null {
  const mlsNumber = listing['mlsNumber']
  if (typeof mlsNumber !== 'string' || !mlsNumber) return null
  if (isIdxWithheld(listing as never)) return null
  // Repliers permissions do not always mirror the RESO raw flags (already in
  // LISTING_FIELDS); sync them so a raw InternetAddressDisplayYN=N also marks
  // the row hidden — and therefore excluded — even if the query filter missed it.
  applySellerFlagsToListing(listing as never)

  const permissions = listing['permissions'] as Record<string, string> | undefined
  // A sold home's page is public whatever displayPublic says (see repliersSearch).
  if (!isSoldListing(listing as never)) {
    if (permissions?.['displayPublic'] === RplYesNo.N) return null
    if (permissions?.['displayInternetEntireListing'] === RplYesNo.N) return null
  }

  const images = Array.isArray(listing['images']) && !(listing['status'] !== 'A' && isPhotoHidden(mlsNumber))
    ? listing['images'].filter((image): image is string => typeof image === 'string' && image.length > 0).slice(0, 5)
    : []
  const address = (listing['address'] ?? {}) as Record<string, unknown>
  const updated = sitemapLastmod(listing)

  const soldPrice = Number(listing['soldPrice'])
  return {
    mlsNumber,
    updatedOn: updated ? String(updated) : null,
    ...(addressField(address, 'neighborhood') ? { neighborhood: addressField(address, 'neighborhood') } : {}),
    ...(Number.isFinite(soldPrice) && soldPrice > 0 ? { soldPrice } : {}),
    images,
    hideAddress: permissions?.['displayAddressOnInternet'] === RplYesNo.N,
    address: {
      streetNumber: addressField(address, 'streetNumber'),
      streetDirectionPrefix: addressField(address, 'streetDirectionPrefix'),
      streetDirection: addressField(address, 'streetDirection'),
      streetName: addressField(address, 'streetName'),
      streetSuffix: addressField(address, 'streetSuffix'),
      unitNumber: addressField(address, 'unitNumber'),
      city: addressField(address, 'city'),
      state: addressField(address, 'state'),
      zip: addressField(address, 'zip'),
    },
  }
}

function toRanked(listing: Record<string, unknown>): RankedSitemapRow | null {
  const row = toRow(listing)
  if (!row) return null
  const path = listingSitemapPath(row)
  if (!path) return null
  const updatedAt = row.updatedOn ? Date.parse(row.updatedOn) : 0
  return {
    row,
    path,
    activeScore: sitemapActiveScore(listing),
    updatedAt: Number.isFinite(updatedAt) ? updatedAt : 0,
  }
}

async function fetchSegmentPage(
  segment: ListingSitemapSegment,
  pageNum: number,
  listingType: RplType,
  status: StatusParams,
): Promise<Record<string, unknown>[]> {
  // No retry on 429: Repliers counts every resend against the limit.
  const result = await repliersSearch(
    segment,
    {
      listings: true,
      pageNum,
      resultsPerPage: REPLIERS_PAGE_SIZE,
      sortBy: RplSortBy.createdOnAsc,
      fields: LISTING_FIELDS,
    },
    listingType,
    status,
  )
  return Array.isArray(result['listings']) ? (result['listings'] as Record<string, unknown>[]) : []
}

/**
 * Collect the whole filtered inventory once: every 100-row Repliers page
 * of every segment (bounded concurrency inside collectSitemapRows), dropped
 * rows removed, slug twins deduped globally, then sorted by the stable
 * (canonical path, mlsNumber) key. Pages are slices of this list.
 */
async function buildInventory(
  plan: Plan,
  listingType: RplType,
  status: StatusParams,
): Promise<ListingSitemapRow[]> {
  const started = Date.now()
  const rows = await collectSitemapRows(
    plan.segments,
    REPLIERS_PAGE_SIZE,
    async (segmentIndex, pageNum) => {
      const segment = plan.segments[segmentIndex]
      if (!segment) return []
      await new Promise((resolve) => setTimeout(resolve, WALK_PAGE_GAP_MS))
      const listings = await fetchSegmentPage(segment, pageNum, listingType, status)
      if (listings.length === 0 && segment.count > 0) {
        console.warn(
          '[listings:sitemap] empty page',
          JSON.stringify({
            pageNum,
            segmentCount: segment.count,
            city: segment.city ?? segment.cities?.[0],
          }),
        )
      }
      return listings
        .map(toRanked)
        .filter((item): item is RankedSitemapRow => item !== null)
    },
    1,
  )
  console.log(
    '[listings:sitemap] inventory',
    JSON.stringify({ type: listingType, status, raw: plan.total, urls: rows.length, ms: Date.now() - started }),
  )
  return rows
}

/**
 * The cached inventory, stale or fresh. A page request never waits for the
 * walk: the walk runs in the background, and until the first one finishes
 * the route answers 503 with Retry-After.
 */
function getInventory(
  plan: Plan,
  listingType: RplType,
  sold: boolean,
  cacheKey: string,
): ListingSitemapRow[] {
  const inventory = inventoryCache.read(cacheKey, sold ? SOLD_TTL_MS : ACTIVE_INVENTORY_TTL_MS, () =>
    runAsBackground(() => buildInventory(plan, listingType, sitemapStatusParams(sold))),
  )
  if (!inventory) {
    throw new ApiError('Listing sitemap is still being built', { status: 503, opts: { 'Retry-After': '300' } })
  }
  return inventory
}

export async function getListingSitemapPage(
  page: number,
  pageSize: number,
  boardIds: number[],
  metaOnly = false,
  listingType: RplType = RplType.Sale,
  sold = false,
): Promise<ListingSitemapPage> {
  // Sold pages may be a whole 10,000-URL sitemap chunk (the route allows it
  // so the stored index and this fallback page the same way).
  const pageMax = sold ? SOLD_PAGE_MAX : SITEMAP_PAGE_MAX
  const size = Math.min(pageMax, Math.max(1, Math.floor(pageSize) || SITEMAP_PAGE_MAX))
  const ids = [...new Set(boardIds.filter((id) => Number.isInteger(id) && id > 0))]
  if (ids.length === 0) return { total: 0, pages: 0, entries: [] }

  const plan = await getPlan(ids, REPLIERS_PAGE_SIZE, listingType, sold)
  // Meta stays on the plan's filtered query count: it must not walk listings.
  if (metaOnly) {
    const total = plan.total
    return { total, pages: total === 0 ? 0 : Math.ceil(total / size), entries: [] }
  }
  if (page < 1) return { total: plan.total, pages: Math.ceil(plan.total / size), entries: [] }

  // Pages slice the stable-sorted, deduped inventory, so `total` here is the
  // number of URLs actually emitted (<= the plan's raw filtered count).
  const cacheKey = `${sold ? 'sold' : 'active'}:${listingType}:${[...ids].sort((a, b) => a - b).join(',')}`
  const inventory = getInventory(plan, listingType, sold, cacheKey)
  const total = inventory.length
  const pages = total === 0 ? 0 : Math.ceil(total / size)
  const start = (page - 1) * size
  return { total, pages, entries: inventory.slice(start, start + size) }
}

/**
 * Every public sale closed between two dates (inclusive, YYYY-MM-DD), as
 * sitemap rows. `updatedOn` on each row is the sold date. Not cached: the
 * stored sold index (soldListingIndex.ts) calls this one window at a time.
 */
export async function collectSoldRows(
  boardIds: number[],
  minSoldDate: string,
  maxSoldDate: string,
  listingType: RplType = RplType.Sale,
): Promise<ListingSitemapRow[]> {
  const status: StatusParams = {
    standardStatus: [RplStandardStatus.Closed],
    minSoldDate,
    maxSoldDate,
  }
  const plan = await buildPlan(boardIds, REPLIERS_PAGE_SIZE, listingType, status)
  if (plan.total === 0) return []
  return buildInventory(plan, listingType, status)
}
