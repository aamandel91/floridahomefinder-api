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

import { applyClubCommunityScope } from '../lib/clubCommunityScope.js'
import { SOUTH_FL_MAP } from '../lib/polygonSearch.js'
import { tenant } from '../config/tenant.config.js'
import { RplSortBy, RplStandardStatus, RplType, RplYesNo } from '../types/repliers.js'
import { repliersListings } from './instances.js'
import {
  maxSegmentCount,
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
  type ListingSitemapRow,
  type RankedSitemapRow,
} from './listingSitemapRows.js'
import { applySellerFlagsToListing, isIdxWithheld } from './scrubber/sellerFlags.js'

export type { ListingSitemapRow } from './listingSitemapRows.js'

const PLAN_TTL_MS = 15 * 60 * 1000
const ACTIVE_STATUSES = [RplStandardStatus.Active, RplStandardStatus.ComingSoon]

const LISTING_FIELDS = [
  'mlsNumber',
  'updatedOn',
  'address.streetNumber',
  'address.streetDirectionPrefix',
  'address.streetDirection',
  'address.streetName',
  'address.streetSuffix',
  'address.unitNumber',
  'address.city',
  'address.state',
  'address.zip',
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

type Plan = {
  segments: ListingSitemapSegment[]
  total: number
  pages: number
  pageSize: number
}

let planCache: { key: string; expiresAt: number; plan: Plan } | null = null
let planInflight: { key: string; promise: Promise<Plan> } | null = null
let inventoryCache: { key: string; expiresAt: number; rows: ListingSitemapRow[] } | null = null
let inventoryInflight: { key: string; promise: Promise<ListingSitemapRow[]> } | null = null
/** Test hook. The plan and stable inventory are cached in-process for 15 minutes. */
export function resetListingSitemapPlanCache(): void {
  planCache = null
  planInflight = null
  inventoryCache = null
  inventoryInflight = null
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

async function repliersSearch(
  segment: SegmentFilter,
  extra: Record<string, unknown>,
  listingType: RplType,
): Promise<Record<string, unknown>> {
  const params: Record<string, unknown> = {
    standardStatus: ACTIVE_STATUSES,
    type: [listingType],
    displayPublic: RplYesNo.Y,
    displayInternetEntireListing: RplYesNo.Y,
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

async function countSegment(segment: SegmentFilter, listingType: RplType): Promise<number> {
  const result = await repliersSearch(
    segment,
    {
      listings: false,
      resultsPerPage: 1,
      pageNum: 1,
    },
    listingType,
  )
  return Number(result['count']) || 0
}

async function aggregateSegment(
  field: 'city' | 'zip',
  segment: SegmentFilter,
  listingType: RplType,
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
  )
  return readAggregate(result, field)
}

async function buildPlan(boardIds: number[], pageSize: number, listingType: RplType): Promise<Plan> {
  const started = Date.now()
  const segmentMax = maxSegmentCount(pageSize)
  const segments = await partitionListingSitemap({
    boardIds,
    segmentMax,
    aggregate: (field, segment) => aggregateSegment(field, segment, listingType),
    count: (segment) => countSegment(segment, listingType),
  })
  const total = segments.reduce((sum, segment) => sum + segment.count, 0)
  const pages = sitemapPageCount(segments, pageSize)
  console.log(
    '[listings:sitemap] plan',
    JSON.stringify({
      boards: boardIds,
      type: listingType,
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

async function getPlan(boardIds: number[], pageSize: number, listingType: RplType): Promise<Plan> {
  const key = `${listingType}:${pageSize}:${[...boardIds].sort((a, b) => a - b).join(',')}`
  if (planCache && planCache.key === key && planCache.expiresAt > Date.now()) {
    return planCache.plan
  }
  if (planInflight?.key === key) return planInflight.promise

  const promise = buildPlan(boardIds, pageSize, listingType)
    .then((plan) => {
      planCache = { key, expiresAt: Date.now() + PLAN_TTL_MS, plan }
      return plan
    })
    .finally(() => {
      if (planInflight?.promise === promise) planInflight = null
    })
  planInflight = { key, promise }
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
  if (permissions?.['displayPublic'] === RplYesNo.N) return null
  if (permissions?.['displayInternetEntireListing'] === RplYesNo.N) return null

  const images = Array.isArray(listing['images'])
    ? listing['images'].filter((image): image is string => typeof image === 'string' && image.length > 0).slice(0, 5)
    : []
  const address = (listing['address'] ?? {}) as Record<string, unknown>
  const updated = listing['updatedOn']

  return {
    mlsNumber,
    updatedOn: updated ? String(updated) : null,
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

function isRateLimit(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'status' in err && (err as { status?: number }).status === 429
}

async function fetchSegmentPage(
  segment: ListingSitemapSegment,
  pageNum: number,
  listingType: RplType,
): Promise<Record<string, unknown>[]> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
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
      )
      return Array.isArray(result['listings']) ? (result['listings'] as Record<string, unknown>[]) : []
    } catch (err) {
      if (!isRateLimit(err) || attempt === 4) throw err
      await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt))
    }
  }
  return []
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
): Promise<ListingSitemapRow[]> {
  const started = Date.now()
  const rows = await collectSitemapRows(
    plan.segments,
    REPLIERS_PAGE_SIZE,
    async (segmentIndex, pageNum) => {
      const segment = plan.segments[segmentIndex]
      if (!segment) return []
      const listings = await fetchSegmentPage(segment, pageNum, listingType)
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
    6,
  )
  console.log(
    '[listings:sitemap] inventory',
    JSON.stringify({ type: listingType, raw: plan.total, urls: rows.length, ms: Date.now() - started }),
  )
  return rows
}

async function getInventory(
  plan: Plan,
  listingType: RplType,
  cacheKey: string,
): Promise<ListingSitemapRow[]> {
  if (inventoryCache && inventoryCache.key === cacheKey && inventoryCache.expiresAt > Date.now()) {
    return inventoryCache.rows
  }
  if (inventoryInflight?.key === cacheKey) return inventoryInflight.promise
  const promise = buildInventory(plan, listingType)
    .then((rows) => {
      inventoryCache = { key: cacheKey, expiresAt: Date.now() + PLAN_TTL_MS, rows }
      return rows
    })
    .finally(() => {
      if (inventoryInflight?.promise === promise) inventoryInflight = null
    })
  inventoryInflight = { key: cacheKey, promise }
  return promise
}

export async function getListingSitemapPage(
  page: number,
  pageSize: number,
  boardIds: number[],
  metaOnly = false,
  listingType: RplType = RplType.Sale,
): Promise<ListingSitemapPage> {
  const size = Math.min(SITEMAP_PAGE_MAX, Math.max(1, Math.floor(pageSize) || SITEMAP_PAGE_MAX))
  const ids = [...new Set(boardIds.filter((id) => Number.isInteger(id) && id > 0))]
  if (ids.length === 0) return { total: 0, pages: 0, entries: [] }

  const plan = await getPlan(ids, REPLIERS_PAGE_SIZE, listingType)
  // Meta stays on the plan's filtered query count: it must not walk listings.
  if (metaOnly) {
    const total = plan.total
    return { total, pages: total === 0 ? 0 : Math.ceil(total / size), entries: [] }
  }
  if (page < 1) return { total: plan.total, pages: Math.ceil(plan.total / size), entries: [] }

  // Pages slice the stable-sorted, deduped inventory, so `total` here is the
  // number of URLs actually emitted (<= the plan's raw filtered count).
  const cacheKey = `${listingType}:${[...ids].sort((a, b) => a - b).join(',')}`
  const inventory = await getInventory(plan, listingType, cacheKey)
  const total = inventory.length
  const pages = total === 0 ? 0 : Math.ceil(total / size)
  const start = (page - 1) * size
  return { total, pages, entries: inventory.slice(start, start + size) }
}
