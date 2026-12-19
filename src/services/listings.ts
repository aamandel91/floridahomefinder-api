import RepliersService from './repliers.js'
import { getFromRedis, setInRedis } from '../lib/listingsRedisCache.js'
import { SEARCH_CACHE_VERSION } from '../lib/searchCacheVersion.js'
import { CACHE_IO_TIMEOUT_MS, withTimeout } from '../lib/withTimeout.js'
import type {
  RplListingsCountDto,
  RplListingsLocationsDto,
  RplListingsSearchDto,
  RplListingsSimilarDto,
  RplListingsSingleDto,
  RplNlpDto
} from '../validate/listings.js'
import {
  RplArea,
  RplCity,
  RplListingsLocationsResponse,
  RplListingsSingleResponse,
  RplNeighborhood
} from './repliers/listings.js'
import { RplClass, RplYesNo } from '../types/repliers.js'
import _debug from 'debug'
import Keyv from 'keyv'
import KeyvMongo from '@keyv/mongo'
import cached, { Cached } from '../lib/decorators/cached.js'
import config, { type AppConfig } from '../config.js'
import { scrubbed } from './scrubber/listings.js'
import { sanitizeRepliersFieldsParam } from './scrubber/mlsExtras.js'
import {
  isIdxWithheld,
  SELLER_FLAG_RAW_FIELDS,
} from './scrubber/sellerFlags.js'
import { ApiError } from '../lib/errors.js'
import { applyClubCommunityScope, getClubNeighborhoods } from '../lib/clubCommunityScope.js'
import { isExcludedPropertyStyle } from '../config/excludedPropertyStyles.js'
import { applyVillaStyle, applyVillaSubtypeFilter } from '../config/villaSubtype.js'
import { isCommercialListing } from '../config/excludedPropertyTypes.js'
import { SOUTH_FL_MAP } from '../lib/polygonSearch.js'
import { rewriteZeroResultRawFilters } from './repliers/zeroResultRawFilters.js'
import { esSearchPlan } from './elasticsearch/listingSearchPlan.js'
import { applyBoardFieldParity } from './repliers/boardFieldParity.js'
import { MlsCityModel } from '../models/City.js'
const debug = _debug('repliers:services:listings')

// Hard geographic limits for the 5 active South Florida counties:
// Miami-Dade, Broward, Palm Beach, Martin, St. Lucie
const SOUTH_FL_MIN_LNG = -81.2
const SOUTH_FL_MAX_LNG = -79.9
const SOUTH_FL_MIN_LAT = 25.05
const SOUTH_FL_MAX_LAT = 27.65

// Pre-built Repliers map polygon for the full 5-county bounding box.
// [lng, lat] order — closed ring per GeoJSON spec.
// Pre-serialized Repliers `map` string for the full 5-county bounding box.
// Repliers expects the map parameter as a JSON string sent via query param.
/**
 * Clamps the incoming `map` parameter (viewport rectangle or drawn polygon)
 * to the 5-county bounding box so that no search — however wide the map is
 * zoomed — ever returns listings from outside the target area.
 *
 * Returns a JSON **string** (not an array) so that axios sends it as a single
 * query-param value that Repliers can parse as a GeoJSON polygon.
 */
function clampMapToSouthFl(
  map: unknown
): string {
  if (!map) return SOUTH_FL_MAP

  let polygons: unknown
  try {
    polygons = typeof map === 'string' ? JSON.parse(map) : map
  } catch {
    return SOUTH_FL_MAP
  }
  if (!Array.isArray(polygons) || polygons.length === 0) return SOUTH_FL_MAP

  // Compute the overall bounding box of all incoming coordinates.
  let minLng = Infinity, maxLng = -Infinity
  let minLat = Infinity, maxLat = -Infinity
  const visit = (value: unknown): void => {
    if (
      Array.isArray(value) &&
      value.length === 2 &&
      typeof value[0] === 'number' &&
      typeof value[1] === 'number'
    ) {
      const lng = value[0], lat = value[1]
      if (lng < minLng) minLng = lng
      if (lng > maxLng) maxLng = lng
      if (lat < minLat) minLat = lat
      if (lat > maxLat) maxLat = lat
      return
    }
    if (Array.isArray(value)) for (const item of value) visit(item)
  }
  visit(polygons)

  // Check if the polygon overlaps with the 5-county area at all.
  const cMinLng = Math.max(minLng, SOUTH_FL_MIN_LNG)
  const cMaxLng = Math.min(maxLng, SOUTH_FL_MAX_LNG)
  const cMinLat = Math.max(minLat, SOUTH_FL_MIN_LAT)
  const cMaxLat = Math.min(maxLat, SOUTH_FL_MAX_LAT)

  // Polygon is entirely outside the 5-county area — fall back to full box.
  if (cMinLng >= cMaxLng || cMinLat >= cMaxLat) return SOUTH_FL_MAP

  // Preserve the original polygon shape. Converting to a bounding rectangle
  // causes listings outside a drawn polygon (but inside its bounding box) to
  // appear in results. Viewport rectangles are already 5-point rings, so this
  // path is safe for both rectangles and arbitrary freehand polygons.
  return typeof map === 'string' ? map : JSON.stringify(polygons)
}

/**
 * Returns true when the params carry a non-map geographic constraint
 * (city / neighborhood / area / mlsNumber / radius) so we can decide
 * whether to inject a default map rectangle.
 */
function hasNonMapGeoConstraint(params: Partial<RplListingsSearchDto>): boolean {
  return !!(
    (params.city && (params.city as string[]).length > 0) ||
    (params.neighborhood && (params.neighborhood as string[]).length > 0) ||
    (params.area && (params.area as string[]).length > 0) ||
    params.mlsNumber ||
    (params.lat && params.long)
  )
}

let sharedCacheStore: KeyvMongo | null = null

function mongoCacheStore(): KeyvMongo | null {
  const uri = process.env['MONGODB_URI']
  if (!uri) return null
  // One client, created on first use — after connectDB has repaired Windows
  // SRV DNS. An import-time client starts before that repair, and @keyv/mongo
  // never settles a failed connect.
  return (sharedCacheStore ??= new KeyvMongo(uri, {
    collection: 'api_cache',
    serverSelectionTimeoutMS: 8000,
  }))
}

function makeSearchCache() {
  const store = mongoCacheStore()
  if (store) {
    return new Keyv<unknown>({ store, namespace: 'listings:search', ttl: config.cache.listingssearch.ttl_ms })
  }
  return new Keyv<unknown>({ namespace: 'listings:search', ttl: config.cache.listingssearch.ttl_ms })
}

const SEARCH_LAST_GOOD_TTL_MS = 7 * 24 * 60 * 60 * 1000 // 7 days — SSR / cold-start fallback

function makeLastGoodSearchCache() {
  const store = mongoCacheStore()
  if (store) {
    return new Keyv<unknown>({ store, namespace: 'listings:search:lastgood', ttl: SEARCH_LAST_GOOD_TTL_MS })
  }
  return new Keyv<unknown>({ namespace: 'listings:search:lastgood', ttl: SEARCH_LAST_GOOD_TTL_MS })
}

// Stale-while-revalidate in-memory store — keeps the last successful response
// for up to 2× TTL so we can serve it during a Repliers saturation spike.
// Keys are the same JSON-stringified param objects used by searchResultCache.
// Capped at MAX_STALE_ENTRIES to prevent unbounded heap growth under sustained
// traffic with many unique query keys.
const MAX_STALE_ENTRIES = parseInt(process.env['MAX_STALE_CACHE_ENTRIES'] || '200')
const staleStore = new Map<string, { value: unknown; expiresAt: number }>()
const STALE_TTL_MS = config.cache.listingssearch.ttl_ms * 2 // serve stale for up to 2× normal TTL

// HELPERS
const allowedAreas = (areas: RplArea[]) =>
  config.settings.locations.allow_all_areas
    ? areas
    : areas.filter((area) =>
        config.settings.locations.allowed_areas.includes(
          area.name.toLowerCase()
        )
      )
const locationClassIdx = (
  locations: RplListingsLocationsResponse,
  rplClass: RplClass
) => locations.boards[0].classes.findIndex((cls) => cls.name === rplClass)
const locationAreas = (
  locations: RplListingsLocationsResponse,
  rplClass: RplClass
) => locations.boards[0].classes[locationClassIdx(locations, rplClass)]!.areas
export default class ListingsService {
  // Short-lived cache for map/city search results. MongoDB-backed so results
  // survive server restarts. Scrubbing is always applied on top so restricted
  // fields are never leaked from a cached entry belonging to another user.
  private _searchResultCache: ReturnType<typeof makeSearchCache> | null = null
  private _lastGoodSearchCache: ReturnType<typeof makeLastGoodSearchCache> | null = null
  private get searchResultCache() {
    return (this._searchResultCache ??= makeSearchCache())
  }
  private get lastGoodSearchCache() {
    return (this._lastGoodSearchCache ??= makeLastGoodSearchCache())
  }

  // In-flight deduplication: if two requests arrive with identical params
  // before the first one completes, the second piggy-backs on the first
  // promise rather than queuing another Repliers call.
  private inFlight = new Map<string, Promise<unknown>>()

  constructor(
    private repliers: RepliersService,
    private config: AppConfig
  ) {}

  private ensureRequiredFields(params: { fields?: string }, lean = false, fieldsOnly = false) {
    let { fields = '' } = params
    // Item 44 — never pass bare `raw` (or confidential raw.*) upstream.
    fields = sanitizeRepliersFieldsParam(fields) ?? ''
    const fieldsArr = fields.split(',')
    // Fields the scrubber reads. Lean (search-bar typeahead) stops here so
    // Repliers does not send photos, history and details nobody shows.
    fieldsArr.push('status', 'lastStatus', 'permissions', 'address', 'duplicates', 'boardId', 'mlsNumber', 'map', 'class', 'type', 'listPrice', 'soldPrice', 'soldDate')
    // fieldsOnly: the caller's own field list is all it will receive, so do
    // not ask Repliers for photos, history and details it would drop.
    if (!lean && !(fieldsOnly && fields.trim())) {
      fieldsArr.push('images', 'imagesScore', 'photoCount', 'details', 'listDate', 'timestamps', 'history', 'office')
    }
    // Item 45 — seller-controlled RESO flags (Delayed Marketing / internet opt-out / AVM).
    fieldsArr.push(...SELLER_FLAG_RAW_FIELDS)
    // MLS subtype: tells villas apart from single family (villaSubtype.ts).
    fieldsArr.push('raw.PropertySubType')
    fields = [...new Set(fieldsArr.filter(Boolean))].join(',')
    params.fields = fields
    return params
  }

  /**
   * Internal exact-search scan. Applies the same tenant/geographic gates as
   * search(), but preserves the caller's lean field list so exhaustive ID
   * scans do not retain thousands of full listing payloads.
   */
  async searchLean(params: RplListingsSearchDto) {
    const { app_state: _state, ...rplParams } = params
    rplParams.displayInternetEntireListing = RplYesNo.Y
    await applyClubCommunityScope(rplParams as Record<string, unknown>)
    if (!hasNonMapGeoConstraint(rplParams)) {
      ;(rplParams as any).map = clampMapToSouthFl(rplParams.map as any)
    }
    return this.repliers.listings.search({ ...rplParams }, true)
  }

  /**
   * Repliers-native bundled search. Global filters are applied to every query;
   * Repliers merges, deduplicates, sorts, counts, and paginates the union.
   */
  async searchBundled(
    params: RplListingsSearchDto,
    queries: Array<Record<string, unknown>>,
  ) {
    const { app_state: _state, ...rplParams } = params
    rplParams.displayInternetEntireListing = RplYesNo.Y
    await applyClubCommunityScope(rplParams as Record<string, unknown>)
    const bundledHasMap = queries.some((query) => query['map'] !== undefined)
    if (!hasNonMapGeoConstraint(rplParams) && !bundledHasMap) {
      ;(rplParams as any).map = clampMapToSouthFl(rplParams.map as any)
    }
    this.ensureRequiredFields(rplParams)
    return this.repliers.listings.search(
      {
        ...rplParams,
        body: { queries },
      } as any,
      true,
    )
  }

  /**
   * Search-bar address matches from the ES copy (actives + recent off-market),
   * scrubbed like search. Null when ES is down; the bar keeps its Repliers lookup.
   */
  @scrubbed('listings')
  async typeahead(params: { q: string; limit: number; app_state?: unknown }) {
    const { elasticsearchListingsService } = await import('./instances.js')
    const listings = await elasticsearchListingsService.typeahead(params.q, params.limit)
    return { available: listings !== null, listings: listings ?? [] }
  }

  @scrubbed('listings')
  async search(params: RplListingsSearchDto) {
    const t0 = Date.now()
    const { app_state: _state, lean, fieldsOnly, allowEs, ...rplParams } = params
    rplParams.displayInternetEntireListing = RplYesNo.Y
    const trimToCallerFields =
      fieldsOnly === true && Boolean(sanitizeRepliersFieldsParam(rplParams.fields ?? '')?.trim())

    // ── Club-communities-only tenant scope ────────────────────────────────────
    // For the `countryclub` tenant (`siteScope.listingFilter ===
    // 'club-communities-only'`), gate every search to the union of neighborhoods
    // from all published Area documents.  This guarantees zero non-club listings
    // regardless of what the caller passes.  No-op for other tenants.
    await applyClubCommunityScope(rplParams as Record<string, unknown>)

    // Always enforce the 5-county geographic boundary:
    // • If a map viewport is present → clamp it to the 5-county box so that
    //   zoomed-out viewports never return clusters from outside the area.
    // • If no map but also no other geo constraint → inject the full 5-county box.
    // • City/neighborhood/area/mlsNumber/radius constraints are left as-is.
    if (!hasNonMapGeoConstraint(rplParams)) {
      ;(rplParams as any).map = clampMapToSouthFl(rplParams.map as any)
    }
    this.ensureRequiredFields(rplParams, lean === true, trimToCallerFields)
    // Single family leaves MLS villas out; Villa takes them in. Before the
    // ES plan and the cache key, so neither answers with the old rule.
    applyVillaSubtypeFilter(rplParams as unknown as Record<string, unknown>)

    // ── 0. Elasticsearch copy of the active listings ─────────────────────────
    // Answers plain filter searches in one fast query, fresher than the 1 h
    // result cache below. Anything it cannot answer exactly goes to Repliers.
    // Opt-in: alert emails and other background jobs need the newest listings
    // and stay on Repliers.
    // Filters whose field differs per MLS board search every board's field
    // (boardFieldParity), on ES as on Repliers.
    let esPlan = null
    if (allowEs === true) {
      const esParams = JSON.parse(JSON.stringify(rplParams)) as Record<string, unknown>
      applyBoardFieldParity(esParams)
      esPlan = esSearchPlan(esParams)
    }
    if (esPlan) {
      const tEs = Date.now()
      const { elasticsearchListingsService } = await import('./instances.js')
      const esResult = await elasticsearchListingsService.searchListings(esPlan)
      if (esResult) {
        console.log('[search:service] result=es', JSON.stringify({ esMs: Date.now() - tEs, count: esResult.count }))
        return esResult
      }
    }

    // Full baths, not total. Rewrite before the cache key so a stored
    // minBaths=3 response (which included 2 full + 1 half) is not reused.
    const fullBathParams = rewriteZeroResultRawFilters(
      rplParams as unknown as Record<string, unknown>,
    )
    for (const key of Object.keys(rplParams)) {
      if (!(key in fullBathParams)) delete (rplParams as Record<string, unknown>)[key]
    }
    Object.assign(rplParams, fullBathParams)

    // Build cache key without `fields` — field projection affects response shape
    // but NOT which listings are returned, so two requests that differ only in
    // fields= share the same cached result (always the full-field response).
    // Also strip `pageNum` from the key so page-1 and page-2 are separate keys
    // but `fields` variance doesn't fragment the cache unnecessarily.
    const { fields: _cacheFields, displayInternetEntireListing: _diel, ...cacheParams } = rplParams as any
    // Lean results lack photos/history, so they never share a full result's key.
    // A caller-trimmed result holds only its own fields, so its key includes them.
    // Keyed by the deployed commit too: no answer saved before a deploy is reused.
    const cacheKey = SEARCH_CACHE_VERSION + JSON.stringify(
      trimToCallerFields
        ? { ...cacheParams, fields: _cacheFields }
        : lean === true ? { ...cacheParams, lean: true } : cacheParams,
    )

    // ── 1a. Redis L1 cache (sub-ms lookup, 1-hour TTL) ────────────────────────
    const tRedis = Date.now()
    const redisHit = await withTimeout(
      getFromRedis(cacheKey),
      CACHE_IO_TIMEOUT_MS,
      undefined,
      'listings redis get',
    )
    if (redisHit !== undefined) {
      console.log('[search:service] result=redis_hit', JSON.stringify({ redisMs: Date.now() - tRedis, totalMs: Date.now() - t0 }))
      return redisHit
    }

    // ── 1b. Keyv (MongoDB) L2 cache lookup ────────────────────────────────────
    const tCache = Date.now()
    const cached = await withTimeout(
      this.searchResultCache.get(cacheKey),
      CACHE_IO_TIMEOUT_MS,
      undefined,
      'listings mongo cache get',
    )
    const cacheLookupMs = Date.now() - tCache
    if (cached !== undefined) {
      console.log('[search:service] result=mongo_hit', JSON.stringify({ cacheLookupMs, totalMs: Date.now() - t0 }))
      // Promote to Redis so subsequent hits skip Mongo.
      void setInRedis(cacheKey, cached)
      return cached
    }

    // ── 2. In-flight deduplication ────────────────────────────────────────────
    const existing = this.inFlight.get(cacheKey)
    if (existing) {
      console.log('[search:service] result=inflight_coalesce', JSON.stringify({ cacheLookupMs, inFlightCount: this.inFlight.size }))
      return existing
    }

    // ── 3. Repliers API call ──────────────────────────────────────────────────
    console.log('[search:service] result=cache_miss', JSON.stringify({
      cacheLookupMs,
      inFlightCount: this.inFlight.size,
      cacheKeyLen: cacheKey.length,
    }))

    const tRepliers = Date.now()
    const fetchPromise = this.repliers.listings.search({ ...rplParams }, true)
      .then(async (results) => {
        const repliersMs = Date.now() - tRepliers
        // Write to all three layers; none is critical-path — fire and forget so
        // we don't hold the large response object in memory for the full ~1s
        // MongoDB write duration (which caused heap OOM spikes under burst load).
        // Cap staleStore to avoid unbounded heap growth: evict the oldest entry
        // when we're at the limit (Map preserves insertion order).
        if (staleStore.size >= MAX_STALE_ENTRIES) {
          staleStore.delete(staleStore.keys().next().value!)
        }
        staleStore.set(cacheKey, { value: results, expiresAt: Date.now() + STALE_TTL_MS })
        const tStore = Date.now()
        void Promise.all([
          this.searchResultCache.set(cacheKey, results),
          this.lastGoodSearchCache.set(cacheKey, results),
          setInRedis(cacheKey, results),
        ]).then(() => {
          console.log('[search:service] cache_write_ok', JSON.stringify({
            cacheStoreMs: Date.now() - tStore,
          }))
        }).catch(() => {
          // non-fatal — staleStore and in-flight dedup cover the brief window
          console.warn('[search:service] cache_write_failed', JSON.stringify({
            cacheStoreMs: Date.now() - tStore,
          }))
        })
        console.log('[search:service] result=repliers_ok', JSON.stringify({
          repliersMs,
          totalMs: Date.now() - t0,
        }))
        return results
      })
      .catch(async (err: any) => {
        const repliersMs = Date.now() - tRepliers
        // ── 3b. Stale fallback when Repliers errors (429, timeout, 5xx) ──────
        const staleEntry = staleStore.get(cacheKey)
        if (staleEntry && staleEntry.expiresAt > Date.now()) {
          console.warn('[search:service] result=stale_fallback', JSON.stringify({
            repliersMs,
            totalMs: Date.now() - t0,
            status: err?.status,
            staleAgeMs: Date.now() - (staleEntry.expiresAt - STALE_TTL_MS),
          }))
          return staleEntry.value
        }
        const lastGood = await withTimeout(
          this.lastGoodSearchCache.get(cacheKey),
          CACHE_IO_TIMEOUT_MS,
          undefined,
          'listings last-good cache get',
        )
        if (lastGood !== undefined) {
          console.warn('[search:service] result=lastgood_fallback', JSON.stringify({
            repliersMs,
            totalMs: Date.now() - t0,
            status: err?.status,
          }))
          return lastGood
        }
        console.error('[search:service] result=repliers_error', JSON.stringify({
          repliersMs,
          totalMs: Date.now() - t0,
          status: err?.status,
          message: err?.message,
        }))
        throw err
      })
      .finally(() => {
        this.inFlight.delete(cacheKey)
      })

    this.inFlight.set(cacheKey, fetchPromise)
    return fetchPromise

    // REMOVED this hack as we crashed on it at times
    // // this is a hack to remove statistics for listings that are not in the requested timeframe
    // return this.ensureStatisticsCorrect(results, params);
  }
  @cached(`listings:count:${SEARCH_CACHE_VERSION}`, config.cache.listingscount.ttl_ms)
  async count(params: RplListingsCountDto) {
    await applyClubCommunityScope(params as Record<string, unknown>)
    if (!hasNonMapGeoConstraint(params)) {
      (params as any).map = clampMapToSouthFl((params as any).map)
    }
    this.ensureRequiredFields(params)
    return await this.repliers.listings.search(
      {
        ...params,
        listings: false
      },
      true
    )
  }

  // REMOVED this hack as we crashed on it at times
  // private ensureStatisticsCorrect(results: RplListingsSearchResponse, requestParams: RplListingsSearchDto) {
  //    if (
  //       "statistics" in results &&
  //       "daysOnMarket" in results.statistics &&
  //       "mth" in results.statistics.daysOnMarket &&
  //       "minListDate" in requestParams
  //    ) {
  //       Object.keys(results.statistics.daysOnMarket.mth).forEach((date) => {
  //          if (dayjs(date, "YYYY-MM").isBefore(dayjs(requestParams.minListDate, "YYYY-MM-DD"))) {
  //             delete results.statistics.daysOnMarket.mth[date];
  //          }
  //       });
  //    }
  //    return results;
  // }

  @scrubbed('similar')
  async similar(params: RplListingsSimilarDto) {
    this.ensureRequiredFields(params)
    const result = await this.repliers.listings.similar({ ...params })

    // ── Club-communities-only tenant scope ─────────────────────────────────
    // Post-filter similar listings so that neighbouring properties from outside
    // the club communities never appear in the "Similar Homes" carousel.
    // Repliers returns the array under `similar` (not `listings`).
    const allowedNeighborhoods = await getClubNeighborhoods()
    const similarRows = (result as any)?.similar
    if (Array.isArray(similarRows)) {
      const allowed = new Set(
        allowedNeighborhoods.map((n) => n.trim().toLowerCase()).filter(Boolean)
      )
      ;(result as any).similar = (similarRows as unknown[]).filter((item) => {
        if (isExcludedPropertyStyle((item as any)?.details?.style)) return false
        if (isCommercialListing(item)) return false
        if (allowedNeighborhoods.length === 0) return true
        const hood = (item as any).address?.neighborhood as string | undefined
        // Keep the listing when: (a) no neighborhood data (conservative — avoid
        // dropping valid club listings with sparse data), or (b) the neighborhood
        // is in the allowed set (case-insensitive — MLS often uppercases names).
        return !hood || allowed.has(hood.trim().toLowerCase())
      })
    }

    return result
  }
  @scrubbed()
  async single(params: RplListingsSingleDto) {
    const { lean, ...rplParams } = params
    // Item 45 — always request seller-controlled RESO flags so validateAvailability
    // can 404 internet-opt-out / Delayed Marketing listings for guests.
    // Lean: card photo carousels fetch only the photo list (no details/history).
    this.ensureRequiredFields(rplParams, lean === true)
    // Repliers expects repeated locationsType params, not a comma-joined string.
    if (Array.isArray(rplParams.locationsType)) {
      rplParams.locationsType = rplParams.locationsType.flatMap((entry) =>
        entry.includes(',') ? entry.split(',').map((s) => s.trim()).filter(Boolean) : [entry]
      )
    }
    const listing = applyVillaStyle(await this.repliers.listings.single(rplParams))
    this.validateAvailability(listing, params)

    // ── Club-communities-only tenant scope ─────────────────────────────────
    // After fetching a single listing, gate it to the club neighborhoods so
    // that a user who navigates directly to a non-club PDP gets a 404 rather
    // than a rendered page with non-club inventory.
    await this.validateClubCommunityScope(listing, params)

    return listing
  }

  /**
   * Throws a 404-equivalent ApiError if the listing's neighborhood is outside
   * the club-community scope for the `club-communities-only` tenant.
   *
   * - No-op for tenants with `listingFilter: 'all'`.
   * - No-op when no Areas are published (the scope is empty and we don't want
   *   to 404 everything during a fresh deploy).
   * - Listings with no `address.neighborhood` are passed through to avoid
   *   dropping valid club properties with incomplete data.
   */
  private async validateClubCommunityScope(
    listing: RplListingsSingleResponse,
    _params?: RplListingsSingleDto,
  ): Promise<void> {
    const allowed = await getClubNeighborhoods()
    if (allowed.length === 0) return // scope not configured — allow all

    const neighborhood = (listing as any).address?.neighborhood as string | undefined
    if (!neighborhood) return // no neighborhood data — keep (conservative)

    if (!allowed.includes(neighborhood)) {
      const statusCode = this.config.settings.hide_unavailable_listings_http_code
      throw new ApiError('Not found', statusCode)
    }
  }
  private validateAvailability(listing: RplListingsSingleResponse, params?: RplListingsSingleDto) {
    const hiddenStatuses =
      this.config.settings.hide_unavailable_listings_statuses
    const statusCode = this.config.settings.hide_unavailable_listings_http_code

    // Prefer RESO standardStatus when present (covers Hold, which has no lastStatus).
    const standardStatus = (listing as Record<string, unknown>)['standardStatus'] as
      | string
      | undefined
    const hiddenStandard = new Set([
      'Expired',
      'Withdrawn',
      'Canceled',
      'Hold',
    ])
    if (standardStatus && hiddenStandard.has(standardStatus)) {
      debug(
        `[ListingsService: single]: %0 has standardStatus %1 and cannot be returned`,
        listing.mlsNumber,
        standardStatus
      )
      throw new ApiError(`Not found. ${standardStatus}`, statusCode)
    }

    const status = listing.lastStatus
    if (hiddenStatuses.includes(status)) {
      debug(
        `[ListingsService: single]: %0 has status %1 and cannot be returned. HiddenStatuses are %2`,
        listing.mlsNumber,
        status,
        hiddenStatuses
      )
      throw new ApiError(`Not found. ${status}`, statusCode)
    }

    // Suppressed listings (displayPublic=N) must not render on direct fetch for
    // unauthenticated requests. The scrubber already strips their private fields,
    // but without this guard the route returns 200 with a stripped body and the
    // PDP renders a sparse page — they appear to exist and are discoverable.
    // Authenticated users bypass this check (agents can view suppressed listings).
    const isGuest = !params?.app_state?.user
    const inScrubScope = this.config.settings.scrubbing_board_ids.includes(listing.boardId)
    const forcePublic = this.config.settings.scrubbing_force_display_public_yes
    if (
      isGuest &&
      inScrubScope &&
      !forcePublic &&
      (listing as any).permissions?.displayPublic === RplYesNo.N
    ) {
      debug(
        `[ListingsService: single]: %0 has displayPublic=N and is suppressed for guest requests`,
        listing.mlsNumber
      )
      throw new ApiError('Not found', statusCode)
    }

    // Item 45 — internet-display opt-out + Delayed Marketing (non-own) must 404
    // for guests on every board. RESO raw flags are checked because Repliers
    // permissions.* does not always mirror InternetEntireListingDisplayYN.
    if (isGuest && isIdxWithheld(listing as any)) {
      debug(
        `[ListingsService: single]: %0 withheld by seller IDX flags for guest requests`,
        listing.mlsNumber
      )
      throw new ApiError('Not found', statusCode)
    }

    // Timeshare / Cabana / Co-Ownership — never render a public PDP.
    if (isExcludedPropertyStyle((listing as any)?.details?.style)) {
      debug(
        `[ListingsService: single]: %0 has excluded property subtype and cannot be returned`,
        listing.mlsNumber
      )
      throw new ApiError('Not found', statusCode)
    }

    // Commercial listings never render a public PDP (Andy, 2026-12-16).
    if (isCommercialListing(listing)) {
      debug(
        `[ListingsService: single]: %0 is a commercial listing and cannot be returned`,
        listing.mlsNumber
      )
      throw new ApiError('Not found', statusCode)
    }
  }
  private areaExist(area_name: string, residentalAreas: RplArea[]) {
    return residentalAreas.find((area) => area.name === area_name)
  }
  private cityExist(
    area_name: string,
    city_name: string,
    residentalAreas: RplArea[]
  ) {
    const areaIdx = residentalAreas.findIndex((area) => area.name === area_name)
    return residentalAreas[areaIdx]?.cities.find(
      (city) => city.name === city_name
    )
  }
  private neighborhoodExist(
    area_name: string,
    city_name: string,
    neighborhood_name: string,
    residentalAreas: RplArea[]
  ) {
    const area = residentalAreas.find((area) => area.name === area_name)
    const city = area?.cities.find((city) => city.name === city_name)
    return city?.neighborhoods.find(
      (neighborhood) => neighborhood.name === neighborhood_name
    )
  }
  private copyArea(area: RplArea, residentalAreas: RplArea[]) {
    residentalAreas.push(area)
  }
  private copyCity(
    area_name: string,
    city: RplCity,
    residentalAreas: RplArea[]
  ) {
    const areaIdx = residentalAreas.findIndex((area) => area.name === area_name)
    residentalAreas[areaIdx]?.cities.push(city)
  }
  private copyNeighborhood(
    area_name: string,
    city_name: string,
    neighborhood: RplNeighborhood,
    residentalAreas: RplArea[]
  ) {
    const areaIdx = residentalAreas.findIndex((area) => area.name === area_name)
    if (areaIdx === undefined) {
      return
    }
    const cityIdx = residentalAreas[areaIdx]?.cities.findIndex(
      (city) => city.name === city_name
    )
    if (cityIdx === undefined) {
      return
    }
    neighborhood.coordinates = null
    debug(
      'Copy neighborhood, area: %s, city: %s, neighborhood: %o ',
      area_name,
      city_name,
      neighborhood
    )
    residentalAreas[areaIdx]?.cities[cityIdx]?.neighborhoods.push(neighborhood)
  }

  // by ref
  private removeEmptyNeighborhoods(
    neighborhoods: Array<RplNeighborhood>,
    limit: number = 0
  ) {
    for (let hoodIdx = 0; hoodIdx < neighborhoods.length; hoodIdx++) {
      const hood = neighborhoods[hoodIdx]!
      if (hood.activeCount <= limit) {
        debug('removing hood: %s', hood.name)
        neighborhoods.splice(hoodIdx, 1)
        hoodIdx -= 1
      }
    }
  }
  private removeEmptyCities(cities: Array<RplCity>, limit: number = 0) {
    for (let cityIdx = 0; cityIdx < cities.length; cityIdx++) {
      const city = cities[cityIdx]!
      if (city.activeCount <= limit) {
        // debug("removing city: %s", city.name);
        cities.splice(cityIdx, 1)
        cityIdx -= 1
        continue
      }
      this.removeEmptyNeighborhoods(city.neighborhoods, limit)

      // Drop city based only if it had only activeCount === 0 hoods
      if (limit === 0) {
        if (0 == city.neighborhoods.length) {
          cities.splice(cityIdx, 1)
          cityIdx -= 1
        }
      }
    }
  }

  // by ref
  private removeEmptyLocations(
    locations: RplListingsLocationsResponse,
    limit: number = 0
  ) {
    const residentalIdx = locations.boards[0].classes.findIndex(
      (cls) => cls.name === RplClass.residential
    )
    const residentalAreas = locations.boards[0].classes[residentalIdx]!.areas
    for (let areaIdx = 0; areaIdx < residentalAreas.length; areaIdx++) {
      const area = residentalAreas[areaIdx]!
      this.removeEmptyCities(area.cities, limit)
      if (0 == area.cities.length) {
        residentalAreas.splice(areaIdx, 1)
        areaIdx -= 1
      }
    }
  }

  // by ref
  private removeCoordinates(locations: RplListingsLocationsResponse) {
    const residentalAreas = locationAreas(locations, RplClass.residential)
    for (let areaIdx = 0; areaIdx < residentalAreas.length; areaIdx++) {
      const area = residentalAreas[areaIdx]!
      if (area.cities.length === 0) continue
      for (let cityIdx = 0; cityIdx < area.cities.length; cityIdx++) {
        const city = area.cities[cityIdx]!
        city.coordinates = null
        if (city.neighborhoods.length === 0) continue
        for (let hoodIdx = 0; hoodIdx < city.neighborhoods.length; hoodIdx++) {
          const hood = city.neighborhoods[hoodIdx]!
          hood.coordinates = null
        }
      }
    }
  }

  // by ref
  private removeExtraBoards(locations: RplListingsLocationsResponse) {
    const boards = locations.boards
    for (let boardIdx = 0; boardIdx < boards.length; boardIdx++) {
      if (boards[boardIdx]!.boardId !== config.settings.locations.boardId) {
        boards.splice(boardIdx, 1)
        boardIdx -= 1
      }
    }
  }

  // by ref
  private removeExtraAreas(
    locations: RplListingsLocationsResponse,
    cls: number
  ) {
    if (config.settings.locations.allow_all_areas) return
    const areas = locations.boards[0].classes[cls]!.areas
    for (let areaIdx = 0; areaIdx < areas.length; areaIdx++) {
      const area = areas[areaIdx]!
      if (
        !config.settings.locations.allowed_areas.includes(
          area.name.toLowerCase()
        )
      ) {
        areas.splice(areaIdx, 1)
        areaIdx -= 1
      }
    }
  }
  @cached('autosuggest:locations:v2', config.cache.statswidget.ttl_ms)
  async locations(
    params: RplListingsLocationsDto
  ): Promise<
    RplListingsLocationsResponse | Cached<RplListingsLocationsResponse>
  > {
    const { dropCoordinates, ...repliersParams } = params
    const locations = await this.repliers.listings.locations({
      ...repliersParams
    })
    // Some Repliers API keys return empty boards for /listings/locations.
    // Fall back to the published City catalog so autosuggest/location pages
    // still have a city+neighborhood tree.
    if (!locations.boards.length) {
      debug(
        'Repliers /listings/locations returned empty boards — using MlsCityModel fallback',
      )
      return this.buildLocationsFromCities(params)
    }
    this.removeExtraBoards(locations)

    // by ref
    const allCondoAreas =
      -1 < locationClassIdx(locations, RplClass.condo)
        ? locationAreas(locations, RplClass.condo)
        : []
    const allResidentalAreas =
      -1 < locationClassIdx(locations, RplClass.residential)
        ? locationAreas(locations, RplClass.residential)
        : []
    if (!allCondoAreas.length || !allResidentalAreas.length) {
      return locations
    }
    const condoAreas = allowedAreas(allCondoAreas)
    const residentalAreas = allowedAreas(allResidentalAreas)
    for (const area of condoAreas) {
      if (this.areaExist(area.name, residentalAreas)) {
        debug('Area exist: %s', area.name)
        for (const city of area.cities) {
          if (this.cityExist(area.name, city.name, residentalAreas)) {
            debug('City exist: %s, area: %s', city.name, area.name)
            for (const neighborhood of city.neighborhoods) {
              if (
                !this.neighborhoodExist(
                  area.name,
                  city.name,
                  neighborhood.name,
                  residentalAreas
                )
              ) {
                this.copyNeighborhood(
                  area.name,
                  city.name,
                  neighborhood,
                  residentalAreas
                )
              }
            }
          } else {
            debug('City not exist: %s, area: %s', city.name, area.name)
            this.copyCity(area.name, city, residentalAreas)
          }
        }
      } else {
        debug('Area not exist: %s', area.name)
        this.copyArea(area, residentalAreas)
      }
    }

    // drop condos class
    if (-1 < locationClassIdx(locations, RplClass.condo)) {
      locations.boards[0].classes.splice(
        locationClassIdx(locations, RplClass.condo),
        1
      )
    }

    // drop extra areas

    if (-1 < locationClassIdx(locations, RplClass.residential)) {
      this.removeExtraAreas(
        locations,
        locationClassIdx(locations, RplClass.residential)
      )
    }
    this.removeEmptyLocations(locations, params.activeCountLimit)
    if (dropCoordinates) {
      this.removeCoordinates(locations)
    }

    // ── Club-communities-only tenant scope ─────────────────────────────────
    // Post-filter the locations tree so that the sidebar location picker and
    // autosuggest only surface cities/neighborhoods that belong to one of the
    // club-community areas.  Non-club neighborhoods are stripped; cities and
    // areas that become empty are pruned by the existing removeEmptyLocations.
    await this.filterLocationsToClubScope(locations)

    return locations
  }

  /**
   * Build a Repliers-shaped locations tree from published City documents when
   * `/listings/locations` returns no boards for this API key.
   */
  private async buildLocationsFromCities(
    params: RplListingsLocationsDto,
  ): Promise<RplListingsLocationsResponse> {
    const boardId =
      (Array.isArray(params.boardId) ? params.boardId[0] : params.boardId) ||
      config.settings.locations.boardId

    const cities = await MlsCityModel.find({ status: 'published' })
      .select('name county state lat lng listingCount neighborhoods')
      .lean()

    const byCounty = new Map<
      string,
      Array<{
        name: string
        activeCount: number
        location: { lat: number; lng: number }
        neighborhoods: Array<{
          name: string
          activeCount: number
          location: { lat: number; lng: number }
        }>
      }>
    >()

    for (const city of cities) {
      const lat = typeof city.lat === 'number' ? city.lat : 0
      const lng = typeof city.lng === 'number' ? city.lng : 0
      if (!city.name || (!lat && !lng)) continue

      const county = city.county || 'Other'
      const hoods = (city.neighborhoods || [])
        .filter((h) => h?.name)
        .map((h) => ({
          name: h.name,
          activeCount: h.activeCount || 0,
          location: { lat, lng },
        }))

      const entry = {
        name: city.name,
        activeCount: city.listingCount || 0,
        location: { lat, lng },
        neighborhoods: hoods,
      }

      const list = byCounty.get(county) || []
      list.push(entry)
      byCounty.set(county, list)
    }

    const areas: RplArea[] = [...byCounty.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([name, cityList]) => ({
        name,
        cities: cityList.sort((a, b) => a.name.localeCompare(b.name)),
      }))

    return {
      boards: [
        {
          boardId: Number(boardId),
          name: 'Florida MLS',
          updatedOn: new Date().toISOString(),
          classes: [
            { name: 'condo', areas: [] },
            { name: 'residential', areas },
          ],
        },
      ],
    } as RplListingsLocationsResponse
  }

  /**
   * For the `club-communities-only` tenant, removes neighborhoods from the
   * locations response that are not in the allowed set, then prunes cities and
   * areas that become empty.  No-op for other tenants or when the scope is
   * empty (fresh deploy / no published Areas).
   */
  private async filterLocationsToClubScope(
    locations: RplListingsLocationsResponse,
  ): Promise<void> {
    const allowed = await getClubNeighborhoods()
    if (allowed.length === 0) return // scope not configured — leave untouched

    const allowedSet = new Set(allowed)

    for (const board of locations.boards) {
      for (const cls of board.classes) {
        for (const area of cls.areas) {
          for (const city of area.cities) {
            // Keep only neighborhoods that belong to the club scope.
            city.neighborhoods = city.neighborhoods.filter(
              (hood) => allowedSet.has(hood.name),
            )
          }
          // Prune cities with no remaining club neighborhoods.
          area.cities = area.cities.filter((city) => city.neighborhoods.length > 0)
        }
        // Prune areas with no remaining cities.
        cls.areas = cls.areas.filter((area) => area.cities.length > 0)
      }
    }
  }
  async nlp(params: RplNlpDto) {
    const { state: _state, ...repliersParams } = params
    const result = await this.repliers.listings.nlp({
      ...repliersParams,
    })
    if ('request' in result && result.request?.url) {
      const params = new URL(result.request.url).searchParams
      delete result.request.url
      result.request.params = Object.fromEntries(params)
    }
    return result
  }
}
