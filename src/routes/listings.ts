import { Router, Request, Response, NextFunction } from 'express'
import {
  listingCountSchema,
  listingSearchSchema,
  listingSimilarSchema,
  listingsLocationsSchema,
  listingsSingleSchema,
  nlpSchema,
} from '../validate/listings.js'
import { RplClass, RplSortBy, RplStatus, RplType } from '../types/repliers.js'
import config from '../config.js'
import { optionalAuth } from '../middleware/auth.js'
import { listingsService, elasticsearchListingsService, repliersListings, adminSettingsService } from '../services/instances.js'
import { getListingSitemapPage } from '../services/listingSitemap.js'
import { getSitemapEsChunk, getSitemapEsMeta } from '../lib/sitemapRedisCache.js'
import { getStoredSoldSitemapPage } from '../services/soldListingIndex.js'
import type { SearchAreaBounds } from '../types/searchArea.js'
import { applyClubCommunityScope, getClubNeighborhoods } from '../lib/clubCommunityScope.js'
import { handleExactSearch } from './exactSearch.js'
import { buildAllowedMap } from '../lib/polygonSearch.js'
import { hasFinancingFilter } from '../services/repliers/zeroResultRawFilters.js'
import { evaluateFeedStatus } from '../lib/feedFreshness.js'
import { projectSearchResultToFields } from '../services/listingFieldProjection.js'
import { mapPinUnsupportedReason } from '../services/elasticsearch/mapPinUnsupportedFilters.js'
import {
  getListingSingleFromRedis,
  setListingSingleInRedis,
} from '../lib/listingsRedisCache.js'
import { findPublishedClubBySlug } from '../lib/findPublishedClubBySlug.js'
import { ClubsService } from '../services/clubs.js'
import { ClubsRepository } from '../repository/clubs.js'
import { CitiesRepository } from '../repository/areas.js'
import { scopeMapPinsToClub } from '../lib/clubMapPinsScope.js'
import { readClubHeadline } from '../lib/clubHeadlineStats.js'
import {
  capInquiryResponse,
  clampInquiryPagination,
  getInquiryMaxResults,
  isSoldSearchQuery,
} from '../services/scrubber/soldGate.js'
import { hidePhotos, loadHiddenPhotos } from '../services/hiddenListingPhotos.js'
import { AssumableLoanDataService } from '../services/assumableLoanData.js'
import { coViewRateLimit, requireSiteOrigin } from '../middleware/rateLimit.js'
import { recordListingBrowse, type ListingSnapshotInput } from '../services/autoSearch.js'
import {
  coViewedMlsNumbers,
  isValidVisitorId,
  keepActiveInOrder,
  recordCoView,
} from '../services/alsoViewed.js'
import { mlsNumberSchema } from '../validate/common.js'

/** Rule 21.19 — cap current inquiries at 2,500 and sold inquiries at 500. */
function enforceInquiryCap(
  value: Record<string, unknown>,
): { maxResults: number; pastCap: boolean } {
  // listings:false statistics-only queries are Rule 15 aggregates — no cap.
  const maxResults = getInquiryMaxResults(value as any)
  if (value['listings'] === false || value['listings'] === 'false') {
    return { maxResults, pastCap: false }
  }

  const clamped = clampInquiryPagination({
    pageNum: value['pageNum'] as number | undefined,
    resultsPerPage: value['resultsPerPage'] as number | undefined,
  }, maxResults)
  if (!clamped) {
    return { maxResults, pastCap: true }
  }
  value['pageNum'] = clamped.pageNum
  value['resultsPerPage'] = clamped.resultsPerPage
  return { maxResults, pastCap: false }
}

/** History / ES payloads that bypass @scrubbed() — sold gate removed; pass through. */
function gateSoldPayload(
  payload: { history?: any[]; listings?: any[]; [k: string]: unknown },
  _user: Express.Request['user'],
  _opts: { filterListings?: boolean } = { filterListings: true }
) {
  return payload
}

// Fallback bounds string (5-county South Florida) used when the admin config
// is not yet loaded. This matches the original hardcoded constant.
const FALLBACK_MAP = JSON.stringify([[
  [-81.2, 27.65],
  [-79.9, 27.65],
  [-79.9, 25.05],
  [-81.2, 25.05],
  [-81.2, 27.65],
]])

function boundsToMapParam(bounds: SearchAreaBounds): string {
  const { minLng, maxLng, minLat, maxLat } = bounds
  return JSON.stringify([[
    [maxLng, maxLat],
    [minLng, maxLat],
    [minLng, minLat],
    [maxLng, minLat],
    [maxLng, maxLat],
  ]])
}

// Simple in-memory cache so the aggregates endpoint doesn't hit MongoDB on
// every request. Refreshed every 5 minutes.
let cachedSearchAreaMap: string | null = null
let cachedExcludePolygon: [number, number][][] | null = null
let cacheExpiresAt = 0

async function getSearchAreaCache(): Promise<{ mapParam: string; excludePolygon: [number, number][][] | null }> {
  if (Date.now() < cacheExpiresAt && cachedSearchAreaMap !== null) {
    return { mapParam: cachedSearchAreaMap, excludePolygon: cachedExcludePolygon }
  }
  try {
    const searchArea = await adminSettingsService.getSearchAreaConfig()
    cachedSearchAreaMap = searchArea.bounds ? boundsToMapParam(searchArea.bounds) : FALLBACK_MAP
    cachedExcludePolygon = searchArea.excludePolygon ?? null
    cacheExpiresAt = Date.now() + 5 * 60 * 1000
  } catch {
    cachedSearchAreaMap = FALLBACK_MAP
    cachedExcludePolygon = null
    cacheExpiresAt = Date.now() + 60 * 1000
  }
  return { mapParam: cachedSearchAreaMap!, excludePolygon: cachedExcludePolygon }
}

function searchLog(method: string, phase: string, meta: Record<string, unknown>) {
  console.log(`[search:${method}] ${phase}`, JSON.stringify(meta))
}

const router = Router()

/**
 * Operational MLS freshness check (Rules 20.2.5 / 21.9).
 * Each configured board's newest active listing `timestamps.idxUpdated` is the
 * feed timestamp MLS disclosures render. `/listings/locations` boards are
 * empty for some Repliers keys, so listings search is the reliable source.
 * A stale or missing stamp returns 503.
 */
router.get('/feed-status', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const boardIds = config.settings.defaults.boardId
    const stamps = await Promise.all(
      boardIds.map(async (boardId) => {
        const result = await repliersListings.search({
          boardId: [boardId],
          status: [RplStatus.A],
          resultsPerPage: 1,
          sortBy: RplSortBy.updatedOnDesc,
          fields: 'timestamps',
        })
        const idxUpdated = result.listings?.[0]?.timestamps?.['idxUpdated']
        return typeof idxUpdated === 'string' ? idxUpdated : null
      }),
    )
    const freshness = evaluateFeedStatus(stamps)
    res
      .status(freshness.stale ? 503 : 200)
      .set('Cache-Control', 'public, max-age=300')
      .json(freshness)
  } catch (err) {
    next(err)
  }
})

/**
 * GET /listings/by-slug?slug=123-main-st-miami-fl-33101
 *
 * Returns all listings indexed in Elasticsearch for the given address slug.
 * Used as a fallback when Repliers has no data for an address (e.g. after
 * their retention window expires for old sold listings).
 */
/**
 * POST /listings/sync-view
 *
 * Upserts a single listing into Elasticsearch. Called fire-and-forget from the
 * frontend when a user views a property page, ensuring that listings not yet
 * covered by the CRON sync are persisted before they age out of Repliers.
 *
 * Body: { mlsNumber: string, boardId: number, listing?: object }
 *
 * When `listing` is supplied (PDP/search row or full single payload), upsert
 * directly — avoids a second Repliers single on the hot view path.
 */
router.post('/sync-view', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { mlsNumber, boardId, listing: listingBody } = req.body as {
      mlsNumber?: string
      boardId?: number
      listing?: Record<string, unknown>
    }
    if (!mlsNumber || typeof mlsNumber !== 'string') {
      res.status(400).json({ message: 'mlsNumber is required' })
      return
    }
    const resolvedBoardId = Number(boardId) || config.settings.defaults.boardId[0]

    try {
      await elasticsearchListingsService.ensureIndex()
      const listing =
        listingBody && typeof listingBody === 'object' && listingBody.mlsNumber
          ? (listingBody as Parameters<typeof elasticsearchListingsService.upsertListing>[0])
          : await repliersListings.single({ mlsNumber, boardId: resolvedBoardId })
      await elasticsearchListingsService.upsertListing(listing, resolvedBoardId)
    } catch (innerErr: any) {
      // Connection errors are suppressed in the service itself (circuit-breaker).
      // Only log unexpected errors that slip through.
      if (innerErr?.name !== 'ConnectionError') {
        console.error('[sync-view] upsert failed', { mlsNumber, boardId: resolvedBoardId }, innerErr?.message ?? innerErr)
      }
    }

    res.status(204).end()
  } catch (err) {
    next(err)
  }
})

/**
 * GET /listings/history?streetNumber=1500&streetName=15th+Street&city=Boca+Raton&zip=33486
 *         [&mlsNumber=B26067702] [&unitNumber=...] [&streetSuffix=...] [&boardId=175]
 *
 * Proxies to the Repliers /listings/history endpoint which dynamically assembles
 * all MLS history for the given address. Returns a `history` array of listing
 * records ordered from most recent to oldest, even across multiple listing cycles.
 *
 * ⚠️  streetDirection is accepted from callers but NOT forwarded to Repliers.
 * Repliers returns Not Found when streetDirection is included (e.g. "SW" for
 * "1500 SW 15th Street"), and our URL slugs never contain the direction token.
 * Forwarding it would silently break history lookups for direction-prefixed
 * addresses. Use mlsNumber when available for the most reliable lookup.
 */
router.get('/history', optionalAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const {
      streetNumber,
      streetName,
      city,
      zip,
      unitNumber,
      streetSuffix,
      // streetDirection is intentionally not forwarded to Repliers — see JSDoc above
      mlsNumber,
      boardId,
    } = req.query as Record<string, string | undefined>

    if (!streetNumber && !mlsNumber) {
      res.status(400).json({ message: 'streetNumber or mlsNumber is required' })
      return
    }

    const params: Record<string, string | number> = {}
    if (streetNumber) params['streetNumber'] = streetNumber
    if (streetName) params['streetName'] = streetName
    if (city) params['city'] = city
    if (zip) params['zip'] = zip
    if (unitNumber) params['unitNumber'] = unitNumber
    if (streetSuffix) params['streetSuffix'] = streetSuffix
    // streetDirection is deliberately excluded from Repliers params
    if (mlsNumber) params['mlsNumber'] = mlsNumber
    if (boardId) params['boardId'] = parseInt(boardId, 10)

    const result = await repliersListings.history(params as any)
    const gated = gateSoldPayload(
      result && typeof result === 'object' ? { ...result } : { history: [] },
      req.user
    )
    // Authenticated history may be private; guest responses are public-cacheable
    // only after sold fields have been stripped.
    if (req.user) {
      res.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=120')
    } else {
      res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=600')
    }
    res.json(gated)
  } catch (err) {
    next(err)
  }
})

router.get('/by-slug', optionalAuth, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const slug = req.query['slug'] as string | undefined
    if (!slug || typeof slug !== 'string') {
      res.status(400).json({ message: 'slug query param is required' })
      return
    }
    let listings = await elasticsearchListingsService.findBySlug(slug)

    // ── Club-communities-only tenant scope ──────────────────────────────────
    // Post-filter ES results so that sold/expired listings outside club
    // neighborhoods are never returned on the club tenant.
    const allowedNeighborhoods = await getClubNeighborhoods()
    if (allowedNeighborhoods.length > 0 && Array.isArray(listings)) {
      const allowedSet = new Set(allowedNeighborhoods)
      listings = listings.filter((item: any) => {
        const hood = item?.address?.neighborhood as string | undefined
        return !hood || allowedSet.has(hood)
      })
    }

    await loadHiddenPhotos()
    if (Array.isArray(listings)) listings.forEach((l: any) => hidePhotos(l))
    const gated = gateSoldPayload({ listings }, req.user)
    res.json(gated)
  } catch (err) {
    next(err)
  }
})

/**
 * GET /listings/aggregates?aggregates=address.city&boardId=175[&city=Miami]
 *
 * Lightweight proxy for Repliers aggregate-only queries used by the
 * "More Filters" panel (cities, neighborhoods, property types, styles).
 * Bypasses the scrubber and map-search validation rules — aggregates contain
 * no PII so neither is needed here.
 */
/**
 * GET /listings/sitemap?page=1&limit=500&boardId=175&boardId=177
 *
 * One page of active sale listings for the public sitemap (Active + Coming Soon).
 * With sold=1, sold homes from the stored sold index instead (back to 2016;
 * limit up to 10,000). Before that index has rows: Repliers, last 3 years.
 * Leases are omitted so a rental at the same address cannot supply the photos.
 * `type` defaults to `sale`. Sale, public display, address display, and
 * street number are filtered in the query (hidden-address listings redirect
 * to a noindex page and are excluded). Repliers pages are 100 rows; those
 * rows are deduped by address slug and packed into `limit`-sized sitemap pages. `total` is
 * the number of URLs and `pages` is ceil(total/limit). `meta=1` returns that
 * count with an empty `entries` array.
 */
/**
 * GET /listings/sitemap/es-meta — current ES-backed sitemap cache (SEO 2.3).
 */
router.get('/sitemap/es-meta', async (_req, res, next) => {
  try {
    const meta = await getSitemapEsMeta()
    if (!meta) {
      res.status(404).json({ error: 'Sitemap ES cache not built yet' })
      return
    }
    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300')
    res.json(meta)
  } catch (err) {
    next(err)
  }
})

/**
 * GET /listings/sitemap/es-chunk/:chunk — one Redis chunk of ES sitemap rows.
 */
router.get('/sitemap/es-chunk/:chunk', async (req, res, next) => {
  try {
    const meta = await getSitemapEsMeta()
    if (!meta) {
      res.status(404).json({ error: 'Sitemap ES cache not built yet' })
      return
    }
    const chunk = Math.max(1, parseInt(String(req.params['chunk']), 10) || 1)
    if (chunk > meta.chunkCount) {
      res.json({ generationId: meta.generationId, chunk, rows: [] as unknown[] })
      return
    }
    const rows = await getSitemapEsChunk(meta.generationId, chunk)
    if (!rows) {
      res.status(404).json({ error: 'Sitemap chunk missing' })
      return
    }
    res.set('Cache-Control', 'public, max-age=900, stale-while-revalidate=3600')
    res.json({ generationId: meta.generationId, chunk, rows })
  } catch (err) {
    next(err)
  }
})

router.get('/sitemap', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const page = Math.max(1, parseInt((req.query['page'] as string) || '1', 10))
    // sold=1: homes sold since SOLD_INDEX_SINCE (2016 by default), read from
    // the stored sold index (services/soldListingIndex.ts). Those pages come
    // from Mongo, so they may be a whole 10,000-URL sitemap chunk at once.
    const sold = req.query['sold'] === '1' || req.query['sold'] === 'true'
    const maxLimit = sold ? 10_000 : 500
    const limit = Math.min(maxLimit, Math.max(1, parseInt((req.query['limit'] as string) || '500', 10)))
    const rawBoards = req.query['boardId']
    const boardList = Array.isArray(rawBoards) ? rawBoards : rawBoards ? [rawBoards] : []
    const requested = boardList
      .map((value) => parseInt(String(value), 10))
      .filter((id) => Number.isFinite(id) && id > 0)
    const boardIds = requested.length > 0 ? requested : config.settings.defaults.boardId
    const metaOnly = req.query['meta'] === '1' || req.query['meta'] === 'true'
    const listingType =
      String(req.query['type'] ?? RplType.Sale).toLowerCase() === RplType.Lease
        ? RplType.Lease
        : RplType.Sale

    const stored =
      sold && listingType === RplType.Sale ? await getStoredSoldSitemapPage(page, limit, metaOnly) : null
    // Until the stored index has rows, sold falls back to the Repliers walk
    // (last 3 years).
    const result =
      stored ?? (await getListingSitemapPage(page, limit, boardIds, metaOnly, listingType, sold))
    res.set('Cache-Control', 'public, max-age=900, stale-while-revalidate=3600')
    res.json(result)
  } catch (err) {
    next(err)
  }
})

/**
 * GET /listings/price-histogram?mode=sale|rent
 *
 * Returns bucketed listing counts for the Price filter histogram.
 *
 * Preferred path: one Elasticsearch `range` aggregation (`size: 0`) over the
 * same filters/map as search — returns 57 counts, constant-ish latency.
 * Fallback: Repliers listPrice paging (small N) or per-bucket count fan-out.
 *
 * Sale buckets match the frontend PRICE_STOPS notches (57 bars, one per stop).
 * Rent keeps equal-width linear buckets.
 */
const PRICE_HISTOGRAM_TTL_MS = 30 * 60 * 1000
const PRICE_HISTOGRAM_CACHE_CONTROL =
  'public, max-age=300, stale-while-revalidate=3600'
/** Parallel Repliers calls when falling back to per-bucket counts. */
const HISTOGRAM_FANOUT_CONCURRENCY = 8
/** Retry failed bucket counts at lower parallelism (avoids rate-limit zeros). */
const HISTOGRAM_FANOUT_RETRY_CONCURRENCY = 3
/**
 * Page size when downloading listPrice for in-memory bucketing. Repliers
 * returns at most 100 rows a page (`pageNum` advances in 100-row pages), so
 * a larger value made ceil(count/size) skip most of the market.
 */
const HISTOGRAM_PRICE_PAGE_SIZE = 100
/**
 * Prefer listPrice paging when count fits in this many listings
 * (ceil(count/100) Repliers calls vs 57 bucket fan-out).
 */
const HISTOGRAM_PRICE_PAGE_MAX_COUNT = 2500
const HISTOGRAM_PRICE_PAGE_CONCURRENCY = 8
/** Cache key version — bump when histogram semantics / reliability change. */
const HISTOGRAM_CACHE_VERSION = 'v10'

/** Same stop table as the frontend PricePanel sale slider. */
const SALE_PRICE_STOPS = [
  0, 50_000, 75_000, 100_000, 125_000, 150_000, 175_000, 200_000, 225_000,
  250_000, 275_000, 300_000, 325_000, 350_000, 375_000, 400_000, 425_000,
  450_000, 475_000, 500_000, // idx 0–19
  550_000, 600_000, 650_000, 700_000, 750_000, 800_000, 850_000, 900_000,
  950_000, 1_000_000, // idx 20–29
  1_100_000, 1_200_000, 1_300_000, 1_400_000, 1_500_000, 1_600_000,
  1_700_000, 1_800_000, 1_900_000, 2_000_000, // idx 30–39
  2_250_000, 2_500_000, 2_750_000, 3_000_000, 3_250_000, 3_500_000,
  3_750_000, 4_000_000, 4_250_000, 4_500_000, 4_750_000, 5_000_000, // idx 40–51
  6_000_000, 7_000_000, 8_000_000, 9_000_000, 10_000_000, // idx 52–56
] as const

type PriceHistogramPayload = {
  maxPrice: number
  buckets: Array<{ min: number; max: number | null; count: number }>
}
const priceHistogramCache = new Map<
  string,
  { expiresAt: number; payload: PriceHistogramPayload }
>()
/** Coalesce concurrent cold misses so one fan-out serves all waiters. */
const priceHistogramInflight = new Map<string, Promise<PriceHistogramPayload>>()

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (next < items.length) {
      const i = next++
      results[i] = await worker(items[i]!, i)
    }
  })
  await Promise.all(runners)
  return results
}

type BucketSpec = { min: number; max: number | null }

function buildSaleBucketSpecs(): BucketSpec[] {
  const specs: BucketSpec[] = []
  for (let i = 0; i < SALE_PRICE_STOPS.length; i++) {
    const min = SALE_PRICE_STOPS[i]!
    if (i === SALE_PRICE_STOPS.length - 1) {
      // Top notch: $10M+ (open-ended).
      specs.push({ min, max: null })
    } else {
      // [stop[i], stop[i+1]) — exclusive of the next notch so adjacent
      // bars don't double-count the boundary price.
      specs.push({ min, max: SALE_PRICE_STOPS[i + 1]! - 1 })
    }
  }
  return specs
}

function buildRentBucketSpecs(): BucketSpec[] {
  const maxPrice = 5_000
  const bucketCount = 30
  const width = Math.round(maxPrice / bucketCount)
  const specs: BucketSpec[] = []
  for (let i = 0; i < bucketCount; i++) {
    const min = i * width
    specs.push({ min, max: min + width })
  }
  return specs
}

/** POST search with light retries — map polygons can exceed GET URL limits. */
async function repliersHistogramSearch(
  params: Record<string, unknown>
): Promise<{ count: number; listings?: Array<{ listPrice?: string | number }> } | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const result = await repliersListings.search(params as any, true)
      if (typeof result?.count === 'number') {
        return {
          count: result.count,
          listings: result.listings as Array<{ listPrice?: string | number }> | undefined,
        }
      }
    } catch {
      // Back off harder — concurrent fan-out often hits 429/5xx under load.
      if (attempt < 2) await new Promise((r) => setTimeout(r, 300 * (attempt + 1)))
    }
  }
  return null
}

function parseListPrice(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) return raw
  if (typeof raw === 'string' && raw.trim()) {
    const n = parseFloat(raw)
    if (Number.isFinite(n) && n > 0) return n
  }
  return null
}

/** Assign prices into contiguous [min, max] bucket specs (last may be open-ended). */
function countPricesIntoBuckets(prices: number[], specs: BucketSpec[]): number[] {
  const counts = new Array<number>(specs.length).fill(0)
  for (const price of prices) {
    for (let i = 0; i < specs.length; i++) {
      const spec = specs[i]!
      if (price < spec.min) continue
      if (spec.max == null || price <= spec.max) {
        counts[i]!++
        break
      }
    }
  }
  return counts
}

type PriceHistogramBuild = {
  payload: PriceHistogramPayload
  /** False when one or more bucket count queries failed after retries. */
  complete: boolean
}

async function buildPriceHistogram(
  mode: 'sale' | 'rent',
  extraFilters: Record<string, unknown> = {}
): Promise<PriceHistogramBuild> {
  const specs = mode === 'rent' ? buildRentBucketSpecs() : buildSaleBucketSpecs()
  const maxPrice =
    mode === 'rent' ? 5_000 : SALE_PRICE_STOPS[SALE_PRICE_STOPS.length - 1]!
  const boardIds = config.settings.defaults.boardId
  const scopeConstraint: Record<string, unknown> = {}
  await applyClubCommunityScope(scopeConstraint)

  // Caller-supplied `map` (viewport / draw tool) wins; otherwise fall back to
  // the admin-configured search-area rectangle.
  const hasCallerMap =
    typeof extraFilters.map === 'string' && extraFilters.map.length > 0
  let mapConstraint: Record<string, unknown> = {}
  if (!hasCallerMap) {
    const { mapParam } = await getSearchAreaCache()
    mapConstraint = { map: mapParam }
  }

  // Never let the caller's price bounds leak in — each bucket sets its own.
  const {
    minPrice: _dropMin,
    maxPrice: _dropMax,
    listings: _dropListings,
    resultsPerPage: _dropRpp,
    pageNum: _dropPage,
    aggregates: _dropAgg,
    boardId: _dropBoard,
    fields: _dropFields,
    ...safeFilters
  } = extraFilters

  const baseParams: Record<string, unknown> = {
    listings: false,
    resultsPerPage: 1,
    boardId: boardIds,
    displayInternetEntireListing: 'Y',
    ...mapConstraint,
    ...scopeConstraint,
    ...safeFilters,
    // Mode defaults when the client didn't send status/type (bare prefetch).
    ...(mode === 'rent'
      ? { type: safeFilters.type ?? 'lease' }
      : {
          ...(safeFilters.status || safeFilters.standardStatus || safeFilters.lastStatus
            ? {}
            : { status: 'A', type: 'sale' }),
        }),
  }

  const emptyPayload = (): PriceHistogramPayload => ({
    maxPrice,
    buckets: specs.map((spec) => ({ min: spec.min, max: spec.max, count: 0 })),
  })

  const bucketParams = (spec: BucketSpec): Record<string, unknown> => {
    const params: Record<string, unknown> = { ...baseParams }
    // Repliers rejects minPrice=0 — use 1 for the first bucket.
    if (spec.min > 0) params.minPrice = spec.min
    else params.minPrice = 1
    if (spec.max != null) params.maxPrice = spec.max
    else delete params.maxPrice
    return params
  }

  // ── Preferred: Elasticsearch range aggregation (one query, size: 0) ───────
  try {
    const clubNeighborhoods = await getClubNeighborhoods()
    const {
      listings: _l,
      resultsPerPage: _r,
      pageNum: _p,
      fields: _f,
      aggregates: _a,
      minPrice: _mn,
      maxPrice: _mx,
      ...esFilters
    } = baseParams
    // ListingTerms is not in the pin index. An ES histogram would ignore FHA,
    // VA, Cash, and a nonsense token and return the unfiltered price spread.
    const esResult = hasFinancingFilter(esFilters)
      ? null
      : await elasticsearchListingsService.priceHistogram(
          esFilters,
          specs,
          clubNeighborhoods
        )
    if (esResult) {
      return {
        complete: true,
        payload: {
          maxPrice,
          buckets: esResult.buckets,
        },
      }
    }
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err)
    console.warn('[price-histogram] ES path failed, using Repliers fallback:', msg)
  }

  // ── Fallback: probe count, then page listPrice when the set is small ─────
  const probe = await repliersHistogramSearch({ ...baseParams })
  if (probe && probe.count === 0) {
    return { payload: emptyPayload(), complete: true }
  }

  if (probe && probe.count > 0 && probe.count <= HISTOGRAM_PRICE_PAGE_MAX_COUNT) {
    const pageCount = Math.ceil(probe.count / HISTOGRAM_PRICE_PAGE_SIZE)
    const pageNums = Array.from({ length: pageCount }, (_, i) => i + 1)
    const pages = await mapPool(
      pageNums,
      HISTOGRAM_PRICE_PAGE_CONCURRENCY,
      async (pageNum) => {
        const result = await repliersHistogramSearch({
          ...baseParams,
          listings: true,
          resultsPerPage: HISTOGRAM_PRICE_PAGE_SIZE,
          pageNum,
          fields: 'listPrice',
        })
        // null = page failed; empty array = page ok but no rows
        return result ? (result.listings ?? []) : null
      }
    )
    if (pages.some((p) => p == null)) {
      // Incomplete page set — fall through to fan-out rather than under-count.
    } else {
      const prices: number[] = []
      for (const listings of pages) {
        for (const listing of listings!) {
          const price = parseListPrice(listing?.listPrice)
          if (price != null) prices.push(price)
        }
      }
      const counts = countPricesIntoBuckets(prices, specs)
      return {
        complete: true,
        payload: {
          maxPrice,
          buckets: specs.map((spec, i) => ({
            min: spec.min,
            max: spec.max,
            count: counts[i] ?? 0,
          })),
        },
      }
    }
  }

  // ── Fallback: per-bucket count fan-out (large markets / probe failure) ────
  // Failed requests must NOT become count 0 — that paints false gaps. Collect
  // successes, then retry misses at lower concurrency.
  type BucketHit = { ok: true; count: number } | { ok: false }
  const fetchBucket = async (spec: BucketSpec): Promise<BucketHit> => {
    const result = await repliersHistogramSearch(bucketParams(spec))
    return result ? { ok: true, count: result.count } : { ok: false }
  }

  const hits = await mapPool(specs, HISTOGRAM_FANOUT_CONCURRENCY, (spec) =>
    fetchBucket(spec)
  )

  const failedIdx = hits
    .map((hit, i) => (hit.ok ? -1 : i))
    .filter((i) => i >= 0)
  if (failedIdx.length > 0) {
    await new Promise((r) => setTimeout(r, 400))
    const retries = await mapPool(
      failedIdx,
      HISTOGRAM_FANOUT_RETRY_CONCURRENCY,
      (i) => fetchBucket(specs[i]!)
    )
    for (let j = 0; j < failedIdx.length; j++) {
      hits[failedIdx[j]!] = retries[j]!
    }
  }

  const complete = hits.every((hit) => hit.ok)
  if (!complete) {
    console.warn(
      '[price-histogram] incomplete fan-out after retries',
      JSON.stringify({
        mode,
        failed: hits.filter((h) => !h.ok).length,
        total: hits.length,
      })
    )
  }

  return {
    complete,
    payload: {
      maxPrice,
      buckets: specs.map((spec, i) => {
        const hit = hits[i]!
        return {
          min: spec.min,
          max: spec.max,
          count: hit.ok ? hit.count : 0,
        }
      }),
    },
  }
}

function histogramBucketCount(mode: 'sale' | 'rent'): number {
  return mode === 'rent' ? 30 : SALE_PRICE_STOPS.length
}

function histogramCacheKey(mode: string, filters: Record<string, unknown>): string {
  // Stable key so viewport/filter-scoped histograms coalesce + cache independently.
  const keys = Object.keys(filters).sort()
  const stable: Record<string, unknown> = {}
  for (const k of keys) stable[k] = filters[k]
  return `${mode}:${HISTOGRAM_CACHE_VERSION}:${JSON.stringify(stable)}`
}

function maybeCacheHistogram(
  cacheKey: string,
  mode: 'sale' | 'rent',
  build: PriceHistogramBuild
): PriceHistogramPayload {
  const { payload, complete } = build
  if (!complete) return payload

  const nonzero = payload.buckets.filter((b) => b.count > 0).length
  // Cache any complete fan-out with a usable signal. High-end stops are
  // often empty; requiring 50% nonzero was discarding good results and
  // forcing repeated 57-query cold starts.
  const minNonzero =
    mode === 'sale'
      ? Math.min(8, Math.floor(payload.buckets.length * 0.15))
      : Math.floor(payload.buckets.length * 0.3)
  if (
    payload.buckets.length >= histogramBucketCount(mode) &&
    nonzero >= minNonzero
  ) {
    priceHistogramCache.set(cacheKey, {
      expiresAt: Date.now() + PRICE_HISTOGRAM_TTL_MS,
      payload,
    })
  }
  return payload
}

router.get('/price-histogram', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const mode = req.query['mode'] === 'rent' ? 'rent' : 'sale'
    // Legacy GET — unscoped search-area histogram (kept for old clients).
    const cacheKey = histogramCacheKey(mode, {})
    const cached = priceHistogramCache.get(cacheKey)
    if (cached && Date.now() < cached.expiresAt) {
      res.set('Cache-Control', PRICE_HISTOGRAM_CACHE_CONTROL)
      return res.json(cached.payload)
    }

    let inflight = priceHistogramInflight.get(cacheKey)
    if (!inflight) {
      inflight = buildPriceHistogram(mode)
        .then((build) => maybeCacheHistogram(cacheKey, mode, build))
        .finally(() => {
          priceHistogramInflight.delete(cacheKey)
        })
      priceHistogramInflight.set(cacheKey, inflight)
    }

    const payload = await inflight
    res.set('Cache-Control', PRICE_HISTOGRAM_CACHE_CONTROL)
    res.json(payload)
  } catch (err) {
    next(err)
  }
})

/**
 * POST /listings/price-histogram
 * Body: { mode?: 'sale'|'rent', filters?: Repliers-shaped params }
 *
 * Scoped to the caller's active filters + map (viewport or draw-tool polygon).
 * Price bounds in `filters` are ignored — each histogram bar sets its own.
 */
router.post('/price-histogram', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body = (req.body && typeof req.body === 'object' ? req.body : {}) as {
      mode?: string
      filters?: Record<string, unknown>
    }
    const mode = body.mode === 'rent' ? 'rent' : 'sale'
    const filters =
      body.filters && typeof body.filters === 'object' && !Array.isArray(body.filters)
        ? body.filters
        : {}
    const cacheKey = histogramCacheKey(mode, filters)
    const cached = priceHistogramCache.get(cacheKey)
    if (cached && Date.now() < cached.expiresAt) {
      res.set('Cache-Control', PRICE_HISTOGRAM_CACHE_CONTROL)
      return res.json(cached.payload)
    }

    let inflight = priceHistogramInflight.get(cacheKey)
    if (!inflight) {
      inflight = buildPriceHistogram(mode, filters)
        .then((build) => maybeCacheHistogram(cacheKey, mode, build))
        .finally(() => {
          priceHistogramInflight.delete(cacheKey)
        })
      priceHistogramInflight.set(cacheKey, inflight)
    }

    const payload = await inflight
    res.set('Cache-Control', PRICE_HISTOGRAM_CACHE_CONTROL)
    res.json(payload)
  } catch (err) {
    next(err)
  }
})

/**
 * POST /listings/map-pins
 * Body: Repliers-shaped filter params + { map, resultsPerPage? }
 *
 * Serves sparse map pins from the Elasticsearch geo index (kept warm by
 * /cron/listings-sync). Returns `{ fallback: true }` when ES can't answer
 * so the frontend can use the live Repliers grid sampler.
 */
router.post('/map-pins', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const body =
      req.body && typeof req.body === 'object' && !Array.isArray(req.body)
        ? (req.body as Record<string, unknown>)
        : {}

    const unsupported = mapPinUnsupportedReason(body)
    if (unsupported) {
      return res.json({
        fallback: true,
        reason: unsupported,
        count: 0,
        listings: [],
        page: 1,
        pageSize: 0,
        numPages: 0,
      })
    }

    const limitRaw = Number(body['resultsPerPage'] ?? body['limit'] ?? 600)
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 1000) : 600

    const clubSlugInBody =
      typeof body['clubSlug'] === 'string' && body['clubSlug'].trim()
        ? body['clubSlug'].trim()
        : ''

    const { mapParam, excludePolygon } = await getSearchAreaCache()
    const filters: Record<string, unknown> = { ...body }
    if (clubSlugInBody) {
      for (const key of [
        'city',
        'neighborhood',
        'area',
        'zip',
        'location',
        'locationId',
        'locationNames',
      ]) {
        delete filters[key]
      }
    }
    delete filters['resultsPerPage']
    delete filters['limit']
    delete filters['pageNum']
    delete filters['listings']
    delete filters['fields']
    delete filters['cluster']
    delete filters['sortBy']
    delete filters['aggregates']

    if (!filters['map']) filters['map'] = mapParam
    if (excludePolygon?.length) {
      const allowedMap = buildAllowedMap(filters['map'], excludePolygon, mapParam)
      if (!allowedMap) {
        return res.json({ count: 0, listings: [], page: 1, pageSize: 0, numPages: 0, source: 'es' })
      }
      filters['map'] = allowedMap
    }

    const clubNeighborhoods = await getClubNeighborhoods()
    const esResult = await elasticsearchListingsService.searchMapPins(
      filters,
      limit,
      clubNeighborhoods
    )

    if (!esResult) {
      return res.json({
        fallback: true,
        reason: 'elasticsearch_unavailable',
        count: 0,
        listings: [],
        page: 1,
        pageSize: 0,
        numPages: 0,
      })
    }

    const clubSlugEarly = clubSlugInBody

    // Zero hits with a populated index usually means the query translated
    // poorly (e.g. Repliers `not:` style params). Let the client fall back.
    if (!esResult.listings.length) {
      if (clubSlugEarly) {
        const headline = readClubHeadline(clubSlugEarly)
        if (headline?.activeCount != null) {
          return res.json({
            source: 'club',
            count: headline.activeCount,
            listings: [],
            page: 1,
            pageSize: 0,
            numPages: 1,
          })
        }
      }
      return res.json({
        fallback: true,
        reason: 'empty',
        count: esResult.count,
        listings: [],
        page: 1,
        pageSize: 0,
        numPages: 0,
      })
    }

    let count = esResult.count
    let listings = esResult.listings
    if (clubSlugEarly) {
      const resolved = await findPublishedClubBySlug(clubSlugEarly)
      if (resolved) {
        const clubSvc = new ClubsService(new ClubsRepository(), new CitiesRepository())
        const club = await clubSvc.getClubBySlug(resolved.slug)
        const scoped = scopeMapPinsToClub(
          club,
          listings as Array<Record<string, unknown>>,
        )
        listings = scoped.listings
        count = scoped.count
        // ES only returns a capped sample; don't leave count >> pins.
        if (listings.length < count) {
          return res.json({
            fallback: true,
            reason: 'club_pin_sample_incomplete',
            count,
            listings: [],
            page: 1,
            pageSize: 0,
            numPages: 0,
          })
        }
      }
    }

    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120')
    res.json({
      source: 'es',
      count,
      listings,
      page: 1,
      pageSize: listings.length,
      numPages: 1,
    })
  } catch (err) {
    next(err)
  }
})

// Filter dropdown values change slowly; one Repliers call per hour per query.
const AGGREGATES_TTL_MS = 60 * 60 * 1000
const aggregatesCache = new Map<string, { expiresAt: number; payload: unknown }>()

router.get('/aggregates', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { aggregates } = req.query
    if (!aggregates || typeof aggregates !== 'string') {
      return res.status(400).json({ message: 'aggregates query param is required' })
    }
    // boardId and city may repeat (?city=A&city=B); repeated city is an OR.
    const toList = (value: unknown) =>
      (Array.isArray(value) ? value : value ? [value] : []).map(String).filter(Boolean)
    const requestedBoards = toList(req.query['boardId'])
      .map((value) => parseInt(value, 10))
      .filter((id) => Number.isFinite(id) && id > 0)
    const boardIds = requestedBoards.length
      ? requestedBoards
      : config.settings.defaults.boardId
    const cities = toList(req.query['city'])

    const cacheKey = JSON.stringify([aggregates, boardIds, [...cities].sort()])
    const cached = aggregatesCache.get(cacheKey)
    if (cached && cached.expiresAt > Date.now()) {
      res.set('Cache-Control', 'public, max-age=3600')
      return res.json(cached.payload)
    }

    // When no city scopes the query, restrict aggregates to the admin-configured
    // bounds so filter dropdowns never surface out-of-area values.
    let geoConstraint: Record<string, unknown>
    if (cities.length) {
      geoConstraint = { city: cities }
    } else {
      const { mapParam } = await getSearchAreaCache()
      geoConstraint = { map: mapParam }
    }

    // ── Club-communities-only tenant scope ──────────────────────────────────
    // Gate aggregate queries (e.g. city/neighborhood filter dropdowns) to the
    // club neighborhoods so the "More Filters" panel never surfaces non-club
    // cities or neighborhoods on the club tenant.
    const scopeConstraint: Record<string, unknown> = {}
    await applyClubCommunityScope(scopeConstraint)

    const results = await repliersListings.search({
      aggregates: aggregates as any,
      listings: false,
      boardId: boardIds,
      ...geoConstraint,
      ...scopeConstraint,
    } as any)
    const payload = { aggregates: results.aggregates || {} }
    aggregatesCache.set(cacheKey, { expiresAt: Date.now() + AGGREGATES_TTL_MS, payload })
    res.set('Cache-Control', 'public, max-age=3600')
    res.json(payload)
  } catch (err) {
    next(err)
  }
})

/**
 * POST /listings/aggregates/filtered
 *
 * Aggregate query with arbitrary Repliers filter params.
 * Used by Custom Link Sections to generate dynamic link lists.
 *
 * Body: { aggregates: string, filters: CustomLinkSectionFilters }
 */
router.post('/aggregates/filtered', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { aggregates: aggField, filters = {} } = req.body as {
      aggregates: string
      filters?: Record<string, unknown>
    }

    if (!aggField || typeof aggField !== 'string') {
      res.status(400).json({ message: 'aggregates field is required' })
      return
    }

    const boardIds = config.settings.defaults.boardId

    // Apply geo constraint unless the filter already scopes by city/neighborhood/zip.
    const hasGeoFilter =
      Array.isArray(filters.city) && filters.city.length > 0 ||
      Array.isArray(filters.neighborhood) && filters.neighborhood.length > 0 ||
      Array.isArray(filters.zip) && filters.zip.length > 0

    let geoConstraint: Record<string, unknown> = {}
    if (!hasGeoFilter) {
      const { mapParam } = await getSearchAreaCache()
      geoConstraint = { map: mapParam }
    }

    // Pass filters through to Repliers — only include defined values.
    const repliersFilters: Record<string, unknown> = {}
    const arrayFields = ['class', 'type', 'city', 'neighborhood', 'zip', 'standardStatus', 'swimmingPool']
    for (const field of arrayFields) {
      const val = filters[field]
      if (Array.isArray(val) && val.length > 0) repliersFilters[field] = val
    }
    const numberFields = [
      'minPrice', 'maxPrice',
      'minBeds', 'maxBeds',
      'minBaths', 'maxBaths',
      'minSqft', 'maxSqft',
      'minYearBuilt', 'maxYearBuilt',
      'maxMaintenanceFee', 'maxDaysOnMarket',
    ]
    for (const field of numberFields) {
      const val = filters[field]
      if (typeof val === 'number' && val > 0) repliersFilters[field] = val
    }
    if (filters.waterfront === true) repliersFilters.waterfront = true
    if (filters.openHouses === true) repliersFilters.openHouses = true

    // ── Club-communities-only tenant scope ──────────────────────────────────
    // Intersect the caller's neighborhood filter (if any) with the allowed club
    // neighborhoods.  When no neighborhood filter is present, inject the full
    // allowed set so non-club aggregates are never returned.
    await applyClubCommunityScope(repliersFilters)

    const results = await repliersListings.search({
      aggregates: aggField as any,
      listings: false,
      boardId: boardIds,
      ...geoConstraint,
      ...repliersFilters,
    } as any)

    res.json({ aggregates: results.aggregates || {} })
  } catch (err) {
    next(err)
  }
})

router.post('/search', optionalAuth, async (req, res, next) => {
  // Accept the exact-search envelope here as well so callers can use the
  // canonical listings endpoint for native and synthetic filters alike.
  if (
    req.body &&
    typeof req.body === 'object' &&
    !Array.isArray(req.body) &&
    req.body.filters &&
    typeof req.body.filters === 'object'
  ) {
    return handleExactSearch(req, res, next)
  }

  const t0 = Date.now()
  const requestId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  searchLog('POST', 'received', {
    requestId,
    auth: !!req.user,
    queryKeys: Object.keys(req.query),
    bodyKeys: Object.keys(req.body || {}),
    ip: req.ip ?? req.headers['x-forwarded-for'],
    ua: req.headers['user-agent'],
    origin: req.headers['origin'] ?? req.headers['referer'],
  })
  try {
    const { imageSearchItems, ...bodyParams } = (req.body as Record<string, unknown>) || {}
    const payload = {
      ...req.query,
      ...bodyParams,
      ...(imageSearchItems !== undefined ? { body: { imageSearchItems } } : {}),
      app_state: { user: req.user },
    }
    const tValidate = Date.now()
    const { error, value } = listingSearchSchema.validate(payload)
    if (error) {
      searchLog('POST', 'validation_error', { requestId, ms: Date.now() - t0, message: error.message })
      return res.status(400).json({ message: error.message })
    }
    const inquiry = enforceInquiryCap(value)
    if (inquiry.pastCap) {
      return res.json({ count: inquiry.maxResults, listings: [], page: value.pageNum, pageSize: 0, numPages: 0, truncated: true })
    }
    searchLog('POST', 'validation_ok', { requestId, validationMs: Date.now() - tValidate })

    const { mapParam, excludePolygon } = await getSearchAreaCache()
    if (excludePolygon?.length) {
      const allowedMap = buildAllowedMap(value.map, excludePolygon, mapParam)
      if (!allowedMap) {
        return res.json({ count: 0, listings: [], page: 1, pageSize: 0, numPages: 0 })
      }
      value.map = allowedMap
      value.mapOperator = 'OR'
    }

    const tService = Date.now()
    // The response is projected to the caller's fields below, so fetch only those.
    const result = await listingsService.search({ ...value, fieldsOnly: true, allowEs: true })
    searchLog('POST', 'service_done', { requestId, serviceMs: Date.now() - tService, totalMs: Date.now() - t0 })

    // SEO-08: honor the *caller's* fields list (snapshot before search expands
    // required fields internally for scrubbing/cache).
    const requestedFields = (value as { fields?: string }).fields
    res.json(projectSearchResultToFields(capInquiryResponse(result, inquiry.maxResults) as { listings?: unknown[] }, requestedFields))
  } catch (err: any) {
    searchLog('POST', 'error', { requestId, totalMs: Date.now() - t0, status: err?.status, message: err?.message })
    next(err)
  }
})

router.get('/search', optionalAuth, async (req, res, next) => {
  const t0 = Date.now()
  const requestId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
  searchLog('GET', 'received', {
    requestId,
    auth: !!req.user,
    map: !!req.query['map'],
    aggregates: req.query['aggregates'],
    pageNum: req.query['pageNum'],
    resultsPerPage: req.query['resultsPerPage'],
    ip: req.ip ?? req.headers['x-forwarded-for'],
    ua: req.headers['user-agent'],
    origin: req.headers['origin'] ?? req.headers['referer'],
  })
  try {
    const payload = {
      ...req.query,
      app_state: { user: req.user },
    }
    const tValidate = Date.now()
    const { error, value } = listingSearchSchema.validate(payload)
    if (error) {
      searchLog('GET', 'validation_error', { requestId, ms: Date.now() - t0, message: error.message })
      return res.status(400).json({ message: error.message })
    }
    const inquiry = enforceInquiryCap(value)
    if (inquiry.pastCap) {
      return res.json({ count: inquiry.maxResults, listings: [], page: value.pageNum, pageSize: 0, numPages: 0, truncated: true })
    }
    searchLog('GET', 'validation_ok', { requestId, validationMs: Date.now() - tValidate })

    const { mapParam, excludePolygon } = await getSearchAreaCache()
    if (excludePolygon?.length) {
      const allowedMap = buildAllowedMap(value.map, excludePolygon, mapParam)
      if (!allowedMap) {
        return res.json({ count: 0, listings: [], page: 1, pageSize: 0, numPages: 0 })
      }
      value.map = allowedMap
      value.mapOperator = 'OR'
    }

    const tService = Date.now()
    // The response is projected to the caller's fields below, so fetch only those.
    const result = await listingsService.search({ ...value, fieldsOnly: true, allowEs: true })
    searchLog('GET', 'service_done', { requestId, serviceMs: Date.now() - tService, totalMs: Date.now() - t0 })

    // Allow browsers and CDN edges to cache unauthenticated map searches.
    // Authenticated requests use a shorter private TTL so user-specific
    // scrubbing is never served to a different user from a shared cache.
    // Sold searches for guests must never be CDN-shared with registered payloads.
    if (req.user || isSoldSearchQuery(value)) {
      res.set('Cache-Control', 'private, max-age=30, stale-while-revalidate=60')
    } else {
      res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=120')
    }
    // SEO-08: honor the *caller's* fields list (snapshot before search expands
    // required fields internally for scrubbing/cache).
    const requestedFields = (value as { fields?: string }).fields
    res.json(projectSearchResultToFields(capInquiryResponse(result, inquiry.maxResults) as { listings?: unknown[] }, requestedFields))
  } catch (err: any) {
    searchLog('GET', 'error', { requestId, totalMs: Date.now() - t0, status: err?.status, message: err?.message })
    next(err)
  }
})

/**
 * GET /listings/typeahead?q=5115 nw 125&limit=10
 * Address / MLS# matches from Elasticsearch for the site search bar.
 * `available: false` = ES is down; the bar falls back to /listings/search.
 */
router.get('/typeahead', optionalAuth, async (req, res, next) => {
  try {
    const q = typeof req.query['q'] === 'string' ? req.query['q'].trim().slice(0, 100) : ''
    const limitRaw = Number(req.query['limit'] ?? 10)
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(Math.floor(limitRaw), 1), 50) : 10
    if (q.length < 3) return res.json({ available: true, listings: [] })
    const result = await listingsService.typeahead({ q, limit, app_state: { user: req.user } })
    res.set(
      'Cache-Control',
      req.user ? 'private, max-age=30' : 'public, max-age=60, stale-while-revalidate=120',
    )
    res.json(result)
  } catch (err) {
    next(err)
  }
})

router.get('/count', optionalAuth, async (req, res, next) => {
  try {
    const { error, value } = listingCountSchema.validate(req.query)
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    res.json(await listingsService.count(value))
  } catch (err) {
    next(err)
  }
})

router.get('/:propertyId/similar', optionalAuth, async (req, res, next) => {
  try {
    const payload = {
      ...req.query,
      propertyId: req.params.propertyId,
      app_state: { user: req.user },
    }
    const { error, value } = listingSimilarSchema.validate(payload)
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    res.json(await listingsService.similar(value))
  } catch (err) {
    next(err)
  }
})

/**
 * POST /listings/:mlsNumber/co-view  { visitorId, listing? }
 * Anonymous view beacon from the listing page (for-sale homes only).
 * `listing` (price, beds, baths, homeType, waterfront, city) also feeds the
 * lead's auto-search profile (services/autoSearch.ts).
 */
router.post('/:mlsNumber/co-view', requireSiteOrigin, coViewRateLimit, async (req, res, next) => {
  try {
    const { error } = mlsNumberSchema.validate(req.params.mlsNumber)
    const visitorId = (req.body as { visitorId?: unknown } | undefined)?.visitorId
    if (error || !isValidVisitorId(visitorId)) {
      return res.status(400).json({ message: 'Invalid view' })
    }
    await recordCoView(visitorId, req.params.mlsNumber)
    const listing = (req.body as { listing?: ListingSnapshotInput }).listing
    if (listing) await recordListingBrowse(visitorId, req.params.mlsNumber, listing)
    res.status(204).end()
  } catch (err) {
    next(err)
  }
})

/**
 * GET /listings/:mlsNumber/also-viewed
 * Active for-sale homes that other visitors of this home also viewed.
 * Empty until enough co-views exist (see services/alsoViewed.ts).
 */
router.get('/:mlsNumber/also-viewed', async (req, res, next) => {
  try {
    const { error } = mlsNumberSchema.validate(req.params.mlsNumber)
    if (error) return res.status(400).json({ message: error.message })
    const order = await coViewedMlsNumbers(req.params.mlsNumber)
    let listings: unknown[] = []
    if (order.length) {
      const result = (await listingsService.search({
        mlsNumber: order,
        status: [RplStatus.A],
        type: [RplType.Sale],
        resultsPerPage: order.length,
        fields: 'mlsNumber',
      } as any)) as { listings?: Array<Record<string, any>> }
      listings = keepActiveInOrder(order, result?.listings || []).map((l) => ({
        mlsNumber: l['mlsNumber'],
        boardId: l['boardId'],
        listPrice: l['listPrice'],
        // Already stripped by the scrubber when the seller opted out of AVMs.
        estimate: l['estimate']
          ? { value: l['estimate'].value, confidence: l['estimate'].confidence }
          : undefined,
        address: l['address'],
        permissions: l['permissions'],
        images: Array.isArray(l['images']) ? l['images'].slice(0, 1) : [],
        timestamps: l['timestamps'] ? { photosUpdated: l['timestamps'].photosUpdated } : undefined,
        details: l['details']
          ? {
              numBedrooms: l['details'].numBedrooms,
              numBathrooms: l['details'].numBathrooms,
              numBathroomsHalf: l['details'].numBathroomsHalf,
              sqft: l['details'].sqft,
              propertyType: l['details'].propertyType,
            }
          : undefined,
      }))
    }
    res.set('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400')
    res.json({ listings })
  } catch (err) {
    next(err)
  }
})

router.get('/locations', optionalAuth, async (req, res, next) => {
  try {
    const dropCoordinates =
      req.query['dropCoordinates'] === undefined
        ? config.settings.locations.drop_coordinates
        : req.query['dropCoordinates']
    const payload = {
      ...req.query,
      class: [RplClass.residential, RplClass.condo],
      dropCoordinates,
    }
    const { error, value } = listingsLocationsSchema.validate(payload)
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    const data = await listingsService.locations(value)
    if (data && typeof data === 'object' && 'expires' in data) {
      res.set('Cache-Control', `private, max-age = ${data.expires}`)
      res.json(data.result)
    } else {
      res.json(data)
    }
  } catch (err) {
    next(err)
  }
})

router.post('/nlp', optionalAuth, async (req, res, next) => {
  try {
    const payload = {
      ...req.body,
      state: { user: req.user },
    }
    const { error, value } = nlpSchema.validate(payload)
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    res.json(await listingsService.nlp(value))
  } catch (err) {
    next(err)
  }
})

/**
 * GET /listings/:mlsNumber/assumable-loan?boardId=175
 *
 * Returns extracted/estimated assumable loan fields for PDP calculator.
 * Parses PrivateRemarks in-process only — never returns private MLS remarks.
 */
router.get(
  '/:mlsNumber/assumable-loan',
  optionalAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const mlsNumber = req.params.mlsNumber
      if (!mlsNumber) {
        return res.status(400).json({ message: 'mlsNumber is required' })
      }

      const boardIdRaw = req.query['boardId']
      const defaultBoardId = config.settings.defaults.boardId[0]
      const boardId =
        typeof boardIdRaw === 'string' && boardIdRaw.trim()
          ? parseInt(boardIdRaw, 10)
          : defaultBoardId

      if (!Number.isFinite(boardId) || boardId <= 0) {
        return res.status(400).json({ message: 'boardId must be a positive number' })
      }

      const service = new AssumableLoanDataService(repliersListings)
      const result = await service.getLoanDataForMls(mlsNumber, boardId)

      // Short public cache — loan balances drift; remarks change with listing updates.
      if (req.user) {
        res.set('Cache-Control', 'private, max-age=60, stale-while-revalidate=120')
      } else {
        res.set('Cache-Control', 'public, max-age=120, stale-while-revalidate=300')
      }
      res.json(result)
    } catch (err) {
      next(err)
    }
  },
)

router.get('/:mlsNumber', optionalAuth, async (req, res, next) => {
  try {
    const payload = {
      mlsNumber: req.params.mlsNumber,
      ...req.query,
      app_state: { user: req.user },
    }
    const { error, value } = listingsSingleSchema.validate(payload)
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    const guest = !req.user
    const cacheKey = guest
      ? JSON.stringify({
          mls: value.mlsNumber,
          boardId: value.boardId,
          fields: value.fields,
          lean: value.lean,
          locations: value.locations,
          locationsSource: value.locationsSource,
          locationsType: value.locationsType,
        })
      : ''
    if (guest) {
      const cached = await getListingSingleFromRedis<Record<string, unknown>>(cacheKey)
      if (cached) {
        // Cached before an admin hid its photos? Apply the current list.
        await loadHiddenPhotos()
        hidePhotos(cached)
        res.set(
          'Cache-Control',
          'public, max-age=120, stale-while-revalidate=300'
        )
        return res.json(cached)
      }
    }
    const listing = await listingsService.single(value)
    if (guest) {
      await setListingSingleInRedis(cacheKey, listing)
      res.set('Cache-Control', 'public, max-age=120, stale-while-revalidate=300')
    }
    res.json(listing)
  } catch (err) {
    next(err)
  }
})

export default router
