import { Router, Request, Response, NextFunction } from 'express'
import { requireAdminApi } from '../middleware/auth.js'
import { ClubsService } from '../services/clubs.js'
import { ClubsRepository } from '../repository/clubs.js'
import { CitiesRepository } from '../repository/areas.js'
import { listingsService, mlsSubdivisionCurationService } from '../services/instances.js'
import {
  effectiveClubBoundary,
  filterListingsToClubBoundary,
  outerRings,
  resolveClubExcludeBoundary,
  toRepliersMapParam,
} from '../lib/clubBoundary.js'
import { dedupeListingsByAddress } from '../lib/listingAddressDedup.js'
import {
  isClubHomeListing,
  withClubSaleHomeClassFilters,
} from '../lib/clubHomeInventory.js'
import { createHash } from 'node:crypto'
import Keyv from 'keyv'
import KeyvMongo from '@keyv/mongo'
import { findPublishedClubBySlug } from '../lib/findPublishedClubBySlug.js'
import {
  gatedClubDocumentsWithUrls,
  redactGatedClubDocuments,
} from '../lib/clubDocumentsPublic.js'
import { ClubModel } from '../models/Club.js'
import { ApiError } from '../lib/errors.js'
import {
  excludeNeighborhoodPatterns,
  excludeZips,
  withCorrectedNeighborhoods,
} from '../lib/clubListingCorrections.js'
import {
  readClubHeadline,
  rememberClubHeadline,
  type ClubHeadlineStats,
} from '../lib/clubHeadlineStats.js'
import { CACHE_IO_TIMEOUT_MS, withTimeout } from '../lib/withTimeout.js'

const router = Router()

/** Fresh club listings. A cron warm keeps page views off Repliers. */
const LISTINGS_CACHE_TTL_MS = 15 * 60 * 1000
/** Last good payload, served when Repliers returns 429 or times out. */
const LISTINGS_STALE_TTL_MS = 6 * 60 * 60 * 1000

let clubListingsCacheStore: KeyvMongo | null = null
function clubListingsCache(): Keyv {
  const uri = process.env['MONGODB_URI']
  if (uri) {
    const store =
      clubListingsCacheStore ??
      (clubListingsCacheStore = new KeyvMongo(uri, {
        collection: 'club_listings_cache',
      }))
    return new Keyv({ store, namespace: 'club-listings' })
  }
  return new Keyv({ namespace: 'club-listings' })
}

const listingsCache = clubListingsCache()
/**
 * Bump when the scope/count semantics change. Old payloads were built by
 * ANDing the boundary with the stored neighborhood/city names, so their
 * `count` and `pins` disagree with what this route now returns; the scope hash
 * alone cannot distinguish them because the inputs are unchanged.
 */
const LISTINGS_CACHE_VERSION = 'v13'

const MATCH_CACHE_TTL_MS = 60 * 60 * 1000 // 1 hour
const matchCache = new Keyv({ namespace: 'club-match' })

function getService() {
  return new ClubsService(new ClubsRepository(), new CitiesRepository())
}

// Public: match a club to a property by neighborhood/city/coordinates (cached 1h)
router.get('/match', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const neighborhood = req.query.neighborhood as string | undefined
    const city = req.query.city as string | undefined
    const lat = req.query.lat ? parseFloat(req.query.lat as string) : undefined
    const lng = req.query.lng ? parseFloat(req.query.lng as string) : undefined

    const cacheKey = `${(neighborhood ?? '').toLowerCase()}:${(city ?? '').toLowerCase()}`
    const hit = await matchCache.get<{ club: unknown } | null>(cacheKey)
    if (hit !== undefined) {
      return res.json(hit)
    }

    const svc = getService()
    const club = await svc.getMatchingClub({ neighborhood, city, lat, lng })
    const payload = { club: club ?? null }
    await matchCache.set(cacheKey, payload, MATCH_CACHE_TTL_MS)
    res.json(payload)
  } catch (err) {
    next(err)
  }
})

// Public: list clubs (optionally by city)
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const svc = getService()
    const featured = req.query.featured === 'true' ? true : undefined
    const areaId = (req.query.areaId ?? req.query.cityId) as string | undefined
    const statusParam = req.query.status as string | undefined
    const status = statusParam === 'draft' ? 'draft' : 'published'
    const withContentOnly =
      req.query.withContent === 'true' || req.query.withContent === '1'
    const result = await svc.getClubs({ areaId, status, featured, withContentOnly })
    res.json(result)
  } catch (err) {
    next(err)
  }
})

// Public: get club by slug, scoped to a city when ?city=<city-slug> is given
router.get('/slug/:slug', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const svc = getService()
    const citySlug =
      typeof req.query.city === 'string' && req.query.city.trim()
        ? req.query.city.trim()
        : undefined
    const resolved = await findPublishedClubBySlug(req.params.slug)
    if (!resolved) {
      return res.status(404).json({ message: 'Club not found' })
    }
    const club = await svc.getClubBySlug(resolved.slug, citySlug)
    if (club.status !== 'published') {
      return res.status(404).json({ message: 'Club not found' })
    }
    res.json({
      ...club,
      documents: redactGatedClubDocuments(club.documents),
    })
  } catch (err) {
    next(err)
  }
})

/**
 * Gated HOA document URLs — not included on the public club payload.
 * Called client-side after the unlock form (soft gate).
 */
router.get('/slug/:slug/gated-documents', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const resolved = await findPublishedClubBySlug(req.params.slug)
    if (!resolved) {
      return res.status(404).json({ message: 'Club not found' })
    }
    const doc = await ClubModel.findOne({ slug: resolved.slug, status: 'published' })
      .select('documents')
      .lean()
    if (!doc) {
      return res.status(404).json({ message: 'Club not found' })
    }
    const documents = gatedClubDocumentsWithUrls((doc.documents as import('../types/clubContent.js').ClubDocument[]) ?? [])
    res.set('Cache-Control', 'private, no-store')
    res.json({ documents })
  } catch (err) {
    next(err)
  }
})

// Converts a daysOnMarket enum value to an ISO date string (days ago from now)
function minListDateFromDaysOnMarket(dom: string): string | undefined {
  const now = new Date()
  const subtractDays = (d: number) => {
    const dt = new Date(now)
    dt.setDate(dt.getDate() - d)
    return dt.toISOString().split('T')[0]
  }
  switch (dom) {
    case 'lastDay': return subtractDays(1)
    case 'lastWeek': return subtractDays(7)
    case 'lastMonth': return subtractDays(30)
    case 'last3Months': return subtractDays(90)
    case 'last6Months': return subtractDays(180)
    case 'lastYear': return subtractDays(365)
    default: return undefined
  }
}

// Maps STYLE_ arrays for a given listingType (mirrors frontend declarations.ts)
const HOME_TYPE_STYLES: Record<string, string[]> = {
  residential: ['Single Family Residence'],
  condo: ['Condominium', 'Apartment', 'Stock Cooperative'],
  townhome: ['Townhouse', 'Villa'],
  multiFamily: ['Multi Family', 'Duplex', 'Triplex', 'Quadruplex'],
  land: ['Unimproved Land', 'Agriculture'],
  commercial: ['Office', 'Retail', 'Industrial', 'Mixed Use', 'Warehouse', 'Hotel/Motel', 'Specialpurpose'],
}
const HOME_TYPE_CLASSES: Record<string, string[]> = {
  residential: ['residential'],
  condo: ['condo'],
  commercial: ['commercial'],
}

/** MLS-authorized public statuses (Articles XX/XXI). Never include Expired/Canceled/Withdrawn/Hold. */
const PUBLIC_STANDARD_STATUSES = new Set([
  'Active',
  'Active Under Contract',
  'Coming Soon',
  'Pending',
  'Closed',
])

/**
 * Build Repliers API params from the stored repliersFilters object.
 *
 * Filtering order (must be preserved across all call sites):
 *   1. Named filters  — city, neighborhood, zip, area, price, beds, etc.
 *   2. Include polygon — sent as Repliers `map` to spatially restrict results.
 *   3. Exclude polygon — post-filter via ray-casting after the Repliers fetch
 *                        (applied by the caller, NOT inside this function).
 */
/** Rows the club grid will actually show as for sale. Terminated and other off-market rows must not inflate the count. */
function isClubForSaleRow(listing: unknown): boolean {
  const row = listing as { status?: string; standardStatus?: string; type?: string }
  if (row.type === 'Lease') return false
  if (row.standardStatus) {
    return row.standardStatus === 'Active' || row.standardStatus === 'Coming Soon'
  }
  return row.status === 'A'
}

type ClubListingsStatus = 'active' | 'rent' | 'sold'

function parseClubListingsStatus(raw: unknown): ClubListingsStatus {
  const s = String(raw || 'active').toLowerCase()
  if (s === 'rent' || s === 'sold') return s
  return 'active'
}

const CLUB_NLP_SCALAR_KEYS = [
  'minPrice',
  'maxPrice',
  'minBeds',
  'maxBeds',
  'minBaths',
  'minSqft',
  'maxSqft',
  'minLotSizeSqft',
  'maxLotSizeSqft',
  'minYearBuilt',
  'maxYearBuilt',
  'minGarageSpaces',
  'maxMaintenanceFee',
] as const

const CLUB_NLP_ARRAY_KEYS = ['style', 'class', 'swimmingPool', 'amenities', 'amenitiesOr'] as const

function pickClubNlpFiltersFromQuery(
  query: Request['query'],
): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const key of CLUB_NLP_SCALAR_KEYS) {
    const raw = query[key]
    if (raw == null || raw === '') continue
    const n = Number(Array.isArray(raw) ? raw[0] : raw)
    if (Number.isFinite(n)) out[key] = n
  }
  for (const key of CLUB_NLP_ARRAY_KEYS) {
    const raw = query[key]
    if (!raw) continue
    const arr = Array.isArray(raw) ? raw.map(String) : String(raw).split(',').map((s) => s.trim()).filter(Boolean)
    if (arr.length) out[key] = arr
  }
  const listingType = query.listingType
  if (listingType) {
    out.listingType = String(Array.isArray(listingType) ? listingType[0] : listingType)
  }
  if (query.search) {
    out.search = String(Array.isArray(query.search) ? query.search[0] : query.search)
  }
  if (query.searchFields) {
    out.searchFields = String(
      Array.isArray(query.searchFields) ? query.searchFields[0] : query.searchFields,
    )
  }
  if (query.waterfront) {
    out.waterfront = String(Array.isArray(query.waterfront) ? query.waterfront[0] : query.waterfront)
  }
  return out
}

/** Keep post-filter aligned with the requested listing status tab. */
export function isClubListingRow(listing: unknown, listingStatus: ClubListingsStatus): boolean {
  if (listingStatus === 'active') return isClubForSaleRow(listing)
  const row = listing as {
    status?: string
    standardStatus?: string
    type?: string
    lastStatus?: string
  }
  if (listingStatus === 'rent') {
    if (row.type !== 'Lease') return false
    if (row.standardStatus) {
      return row.standardStatus === 'Active' || row.standardStatus === 'Coming Soon'
    }
    return row.status === 'A'
  }
  if (row.standardStatus === 'Closed') return true
  return row.lastStatus === 'Sld' || row.lastStatus === 'Lsd'
}

export function buildRepliersParams(
  filters: Record<string, unknown>,
  overrides: { resultsPerPage: number; boundary?: [number, number][][] }
): Record<string, unknown> {
  const params: Record<string, unknown> = {
    resultsPerPage: overrides.resultsPerPage,
    sortBy: (filters.sortBy as string) || 'createdOnDesc',
  }

  // ── Listing status → type + standardStatus ────────────────────────────────
  const listingStatus = (filters.listingStatus as string) || 'active'
  switch (listingStatus) {
    case 'rent':
      params.type = 'lease'
      params.standardStatus = ['Active', 'Coming Soon']
      break
    case 'sold':
      params.type = 'sale'
      params.standardStatus = ['Closed']
      break
    case 'all':
      params.type = 'sale'
      params.standardStatus = [
        'Active',
        'Coming Soon',
        'Active Under Contract',
        'Pending',
        'Closed',
      ]
      break
    case 'active':
    default:
      params.type = 'sale'
      params.standardStatus = ['Active', 'Coming Soon']
  }

  // Legacy status/standardStatus overrides (backward compat) — strip forbidden statuses.
  if ((filters.status as string[])?.length) params.status = filters.status
  if ((filters.standardStatus as string[])?.length) {
    const sanitized = (filters.standardStatus as string[]).filter((s) =>
      PUBLIC_STANDARD_STATUSES.has(s)
    )
    if (sanitized.length) params.standardStatus = sanitized
  }

  // ── Home type → class + style ─────────────────────────────────────────────
  const listingType = filters.listingType as string | undefined
  if (listingType && listingType !== 'allListings') {
    if (HOME_TYPE_CLASSES[listingType]) params.class = HOME_TYPE_CLASSES[listingType]
    if (HOME_TYPE_STYLES[listingType]) params.style = HOME_TYPE_STYLES[listingType]
  } else if (!listingType) {
  // Legacy class field (accepts Repliers or MLS class spellings)
    if ((filters.class as string[])?.length) {
      params.class = (filters.class as string[]).map((value) => {
        if (value === 'ResidentialProperty') return 'residential'
        if (value === 'CondoProperty') return 'condo'
        return value
      })
    }
  }

  // Multi-style filter (club page home-type checkboxes → merged Repliers styles).
  const multiStyle = filters.style as string[] | undefined
  if (multiStyle?.length) {
    params.style = [...new Set(multiStyle.map(String))]
  }

  // ── Boundary / map polygon ─────────────────────────────────────────────────
  // Repliers requires map as a JSON string (not a raw array), whether it is
  // sent as a GET query param or a POST body.  JSON.stringify here ensures the
  // value is always in the correct format regardless of whether
  // listingsService applies clampMapToSouthFl (which re-serialises) or not.
  // Caller-passed boundary (effectiveClubBoundary) wins over a stale
  // repliersFilters.map on the same payload — admin draws on Club.boundary while
  // city/neighborhood names often remain in repliersFilters for display only.
  const rawBoundary = outerRings(overrides.boundary).length
    ? overrides.boundary
    : outerRings(filters.map).length
      ? (filters.map as [number, number][][])
      : null
  // Serialise as a MultiPolygon ([[ring], [ring], ...]): a bare [ring, ring]
  // array is parsed by Repliers as one polygon whose later rings are holes.
  const mapParam = toRepliersMapParam(rawBoundary)
  if (mapParam) {
    params.map = mapParam
  }

  // ── Geographic ────────────────────────────────────────────────────────────
  // The boundary is the club's authoritative geography, so when one is present
  // we deliberately DROP the stored city/neighborhood/zip/area names: Repliers
  // ANDs named filters with the polygon, and the admin saves the base
  // community name while the MLS files each parcel under its own variant.
  //   "Aberdeen"      → MLS: ABERDEEN 4 / ABERDEEN 17 / ABERDEEN COUNTRY CLUB
  //   "Broken Sound"  → MLS: BANYANS / TANGLEWOOD / CEDAR CAY (Arvida parcels)
  //   "Hunters Run"   → MLS: SOUTHPORT AT HUNTERS RUN CONDO
  // The intersection was therefore far smaller than the club itself (Aberdeen:
  // 2 of 41 homes; Hunters Run and Stonebridge: 0 of 38 / 0 of 8), which made
  // the map pins under-count the market-stats card — that card has always been
  // polygon-only, so it is the correct side of the disagreement. Price, beds,
  // status and feature filters still apply inside the polygon.
  if (!mapParam) {
    if ((filters.city as string[])?.length) params.city = filters.city
    if ((filters.neighborhood as string[])?.length) params.neighborhood = filters.neighborhood
    if ((filters.zip as string[])?.length) params.zip = filters.zip
    if ((filters.area as string[])?.length) params.area = filters.area
  }

  // ── Price ─────────────────────────────────────────────────────────────────
  if (filters.minPrice) params.minPrice = filters.minPrice
  if (filters.maxPrice) params.maxPrice = filters.maxPrice

  // ── Beds / Baths ──────────────────────────────────────────────────────────
  if (filters.minBeds) params.minBeds = filters.minBeds
  if (filters.maxBeds) params.maxBeds = filters.maxBeds
  if (filters.minBaths) params.minBaths = filters.minBaths

  // ── Size ──────────────────────────────────────────────────────────────────
  if (filters.minSqft) params.minSqft = filters.minSqft
  if (filters.maxSqft) params.maxSqft = filters.maxSqft
  if (filters.minLotSizeSqft) params.minLotSizeSqft = filters.minLotSizeSqft
  if (filters.maxLotSizeSqft) params.maxLotSizeSqft = filters.maxLotSizeSqft

  // ── Property details ──────────────────────────────────────────────────────
  if (filters.minYearBuilt) params.minYearBuilt = filters.minYearBuilt
  if (filters.maxYearBuilt) params.maxYearBuilt = filters.maxYearBuilt
  if (filters.minGarageSpaces) params.minGarageSpaces = filters.minGarageSpaces
  if (filters.maxMaintenanceFee != null) params.maxMaintenanceFee = filters.maxMaintenanceFee

  // ── Features ──────────────────────────────────────────────────────────────
  // `['Y']` is the subtype sentinel. BeachesMLS stores pool feature text
  // ("In Ground, Private"), and sending Y makes Repliers return zero rows.
  // The listings route post-filters that sentinel instead.
  const poolValues = filters.swimmingPool as string[] | undefined
  const poolIsYesFlag = poolValues?.length === 1 && poolValues[0] === 'Y'
  if (poolValues?.length && !poolIsYesFlag) params.swimmingPool = poolValues
  if (filters.waterfront) params.waterfront = filters.waterfront
  if ((filters.amenities as string[])?.length) params.amenities = filters.amenities
  if ((filters.amenitiesOr as string[])?.length) params.amenitiesOr = filters.amenitiesOr
  for (const [key, value] of Object.entries(filters)) {
    if (key.startsWith('raw.') || key.startsWith('details.')) {
      params[key] = value
    }
  }

  // ── Recency ───────────────────────────────────────────────────────────────
  if (filters.daysOnMarket) {
    const minDate = minListDateFromDaysOnMarket(filters.daysOnMarket as string)
    if (minDate) params.minListDate = minDate
  }

  // ── Open houses ───────────────────────────────────────────────────────────
  if (filters.openHouses) {
    params.openHouses = true
    if (filters.minOpenHouseDate) params.minOpenHouseDate = filters.minOpenHouseDate
    if (filters.maxOpenHouseDate) params.maxOpenHouseDate = filters.maxOpenHouseDate
  }

  // ── Keyword search ────────────────────────────────────────────────────────
  if (filters.search) {
    params.search = filters.search
    params.searchFields = (filters.searchFields as string) || 'details.description'
  }

  return params
}

// ─── Map pins ──────────────────────────────────────────────────────────────

/** Page size used when paging through every listing inside a boundary. */
const PIN_PAGE_SIZE = 100
/**
 * Card `resultsPerPage` can be 1 (SEO counts). Inventory still needs enough rows
 * from Repliers so the public `count` is not capped at the card page size.
 */
const CLUB_LISTINGS_PROBE_RPP = 72
/** Safety cap — a club boundary with more than this is almost certainly wrong. */
const PIN_MAX = 800

interface ClubStats {
  activeCount: number
  medianListPrice: number | null
  avgDom: number | null
  avgPricePerSqft: number | null
}

/** Public inventory = post-filtered in-club rows (matches grid / map pins). */
function clubPolygonInventoryCount(
  _listingStatus: ReturnType<typeof parseClubListingsStatus>,
  _repliersCount: number,
  filteredCount: number,
): number {
  return filteredCount
}

type ListingsPayload = {
  listings: unknown[]
  count: number
  repliersCount?: number
  pins?: Array<Record<string, unknown>>
  stats?: ClubStats
}

/** Older caches stored raw polygon totals; coerce to in-club inventory on read. */
function normalizeClubListingsPayload(
  hit: ListingsPayload,
  listingStatus: ReturnType<typeof parseClubListingsStatus>,
): ListingsPayload {
  if (listingStatus !== 'active' || hit.repliersCount == null) return hit
  if (hit.count <= hit.repliersCount) return hit
  const activeCount =
    hit.stats?.activeCount != null && hit.stats.activeCount <= hit.repliersCount
      ? hit.stats.activeCount
      : hit.count
  return {
    ...hit,
    count: activeCount,
    stats: hit.stats ? { ...hit.stats, activeCount } : hit.stats,
  }
}

function median(nums: number[]): number | null {
  if (!nums.length) return null
  const sorted = [...nums].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  if (sorted.length % 2) return sorted[mid]
  return (sorted[mid - 1] + sorted[mid]) / 2
}

/**
 * Compute the four-stat block from the exact rows that produced the count.
 * Median list price, average days on market and average list $/sqft are all
 * calculated from the same boundary-filtered, deduplicated listing set so they
 * cannot drift from the active count.
 */
function parseListingDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Days since original list date — not days since the last status change. */
function activeDaysListed(row: Record<string, unknown>): number | null {
  const timestamps = row.timestamps as { listingEntryDate?: string | null } | null | undefined
  const start =
    parseListingDate(timestamps?.listingEntryDate) ?? parseListingDate(row.listDate)
  if (!start) return null
  const days = Math.round((Date.now() - start.getTime()) / 86_400_000)
  if (!Number.isFinite(days) || days < 0 || days > 3650) return null
  return days
}

function computeListingStats(rows: Array<Record<string, unknown>>): ClubStats {
  const prices: number[] = []
  const doms: number[] = []
  const pricePerSqfts: number[] = []
  const homeRows = rows.filter((row) => isClubHomeListing(row))

  for (const row of homeRows) {

    const price = typeof row['listPrice'] === 'number' ? row['listPrice'] : null
    if (price != null && price > 0) prices.push(price)

    const dom = activeDaysListed(row)
    if (dom != null) doms.push(dom)

    const sqftRaw = (row['details'] as Record<string, unknown> | undefined)?.['sqft']
    const sqft =
      typeof sqftRaw === 'number'
        ? sqftRaw
        : typeof sqftRaw === 'string'
          ? Number(sqftRaw)
          : NaN
    if (Number.isFinite(sqft) && sqft > 100 && price != null && price > 0) {
      pricePerSqfts.push(price / sqft)
    }
  }

  return {
    activeCount: homeRows.length,
    medianListPrice: median(prices),
    avgDom: doms.length
      ? Math.round(doms.reduce((a, b) => a + b, 0) / doms.length)
      : null,
    avgPricePerSqft: pricePerSqfts.length
      ? Math.round(pricePerSqfts.reduce((a, b) => a + b, 0) / pricePerSqfts.length)
      : null,
  }
}

/**
 * Every listing inside the club boundary as a lean map pin.
 *
 * The club page shows "N homes" from the Repliers total but only fetches one
 * page of cards for the grid; the map must still plot all N. Requesting the
 * full listing payload for that was ~204 KB for a 25-listing club, so this
 * pages through with a narrow field projection instead (~19 KB for the same).
 *
 * The returned rows use the SAME scope, status set and boundary post-filter as
 * `buildRepliersParams` + `filterListingsToClubBoundary`, and the result is
 * deduplicated by mlsNumber, so the pin count can never disagree with the
 * stats card.
 *
 * Dedupe matters for large clubs: Repliers' `createdOnDesc` sort is not fully
 * stable across a paged sweep, so consecutive pages can repeat a listing and
 * silently drop another (PGA National returned 663 rows for a count of 664,
 * with 4 duplicates). Counting unique mlsNumbers is what the map plots.
 */
function pinsFromRows(rows: Array<Record<string, unknown>>): {
  pins: Array<Record<string, unknown>>
  stats: ClubStats
} {
  const rawPins = dedupeListingsByAddress(rows).slice(0, PIN_MAX)
  const pins = rawPins.map((listing) => {
    const map = (listing['map'] ?? {}) as Record<string, unknown>
    return {
      mlsNumber: listing['mlsNumber'],
      listPrice: listing['listPrice'] ?? null,
      status: listing['status'] ?? 'A',
      listDate: listing['listDate'] ?? null,
      timestamps: listing['timestamps'] ?? null,
      address: listing['address'] ?? null,
      permissions: listing['permissions'] ?? null,
      map: {
        latitude: map['latitude'],
        longitude: map['longitude'],
      },
    }
  })
  return { pins, stats: computeListingStats(rawPins) }
}

async function fetchClubPins(opts: {
  boundary?: [number, number][][]
  repliersFilters: Record<string, unknown>
  excludeBoundary?: [number, number][][]
  excludeNeighborhoods?: RegExp[]
  excludeZips?: string[]
  /** Continue a sweep whose first page was already fetched. */
  startPage?: number
  seed?: Array<Record<string, unknown>>
}): Promise<{
  pins: Array<Record<string, unknown>>
  stats: ClubStats
}> {
  const scopeBoundary = effectiveClubBoundary({
    boundary: opts.boundary,
    repliersFilters: opts.repliersFilters,
  })

  const base = buildRepliersParams(opts.repliersFilters, {
    resultsPerPage: PIN_PAGE_SIZE,
    boundary: opts.boundary ?? undefined,
  })
  base.fields =
    'mlsNumber,map,listPrice,status,lastStatus,listDate,timestamps,address,permissions,daysOnMarket,details.sqft'
  base.listings = true

  // Keyed by mlsNumber — a repeated row from an unstable page boundary must not
  // be counted twice, and must not consume a slot that hides a real listing.
  const pins = new Map<string, Record<string, unknown>>()
  let page = opts.startPage ?? 1
  const seeded = opts.seed ?? []
  for (const listing of seeded) {
    const key = String(listing['mlsNumber'] ?? '')
    if (!key) continue
    pins.set(key, listing)
  }
  let numPages = 1
  // A page view must not walk dozens of Repliers pages. Two extra pages on
  // top of the first search is the cap; the rest stays for a warm cache.
  const lastPage = page + 1

  do {
    const pageResult = await listingsService.search({
      ...base,
      pageNum: page,
    } as any)
    const rows = ((pageResult as any)?.listings ?? []) as Array<Record<string, unknown>>
    if (!rows.length) break

    // Same ray-casting guard the grid uses, so a Repliers `map` miss cannot
    // add an extra pin outside the club.
    const filtered = filterListingsToClubBoundary(rows, {
      boundary: scopeBoundary,
      excludeBoundary: opts.excludeBoundary ?? undefined,
      excludeNeighborhoods: opts.excludeNeighborhoods,
      excludeZips: opts.excludeZips,
    })
    for (const listing of (filtered.listings as Array<Record<string, unknown>>).filter(
      (row) => isClubForSaleRow(row) && isClubHomeListing(row),
    )) {
      const key = String(listing['mlsNumber'] ?? '')
      if (!key) continue
      const existing = pins.get(key)
      // MLS duplicate records share an mlsNumber but can disagree on status
      // (e.g. an Active row and a stale Terminated twin). Keep the active one.
      if (!existing || (existing['status'] !== 'A' && listing['status'] === 'A')) {
        pins.set(key, listing)
      }
    }

    numPages = (pageResult as any)?.numPages ?? 1
    page++
  } while (page <= numPages && page <= lastPage && pins.size < PIN_MAX)

  return pinsFromRows([...pins.values()])
}

// Public: get listings for a club. Fresh for 15 minutes; last good for 6 hours.
/** Beaches stores pool feature text, not Y/N. Empty, N, and None are not a pool home. */
function listingHasPool(row: unknown): boolean {
  const pool = (row as { details?: { swimmingPool?: unknown } })?.details?.swimmingPool
  if (pool == null || pool === false) return false
  const text = (Array.isArray(pool) ? pool.join(',') : String(pool)).trim()
  if (!text) return false
  return !/^(n|no|none|false)$/i.test(text)
}

router.get('/slug/:slug/listings', async (req: Request, res: Response, next: NextFunction) => {
  let staleKey: string | undefined
  try {
    const svc = getService()
    const club = await svc.getClubBySlug(req.params.slug)
    const listingStatus = parseClubListingsStatus(req.query.listingStatus)
    const filters = withClubSaleHomeClassFilters({
      ...withCorrectedNeighborhoods(
        club.slug,
        (club.repliersFilters ?? {}) as Record<string, unknown> & { neighborhood?: string[] | null },
      ),
      listingStatus,
      ...pickClubNlpFiltersFromQuery(req.query),
    }) as Record<string, unknown>
    const styleQuery = req.query.style
    if (styleQuery) {
      const styles = Array.isArray(styleQuery)
        ? styleQuery.map(String)
        : String(styleQuery)
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
      if (styles.length) filters.style = styles
    }
    const excludeNeighborhoods = excludeNeighborhoodPatterns(club.slug)
    const droppedZips = excludeZips(club.slug)
    const rppCap = listingStatus === 'active' ? 72 : 72
    const resultsPerPage = Math.min(parseInt(req.query.resultsPerPage as string || '9', 10), rppCap)
    const pageNum = Math.max(1, parseInt(String(req.query.pageNum ?? '1'), 10) || 1)
    // `includePins=1` additionally returns a lean pin row for EVERY listing in
    // the boundary. Without it the map can only plot the card page (9 or 24),
    // which undercounts the "N homes" total shown from Repliers' count.
    const includePins =
      listingStatus === 'active' &&
      (req.query.includePins === '1' || req.query.includePins === 'true')
    // The club boundary (repliersFilters.map, else Club.boundary) is the scope
    // for this club's listings — never the bare city filter. Include it (and
    // the filters) in the cache key so an admin boundary edit cannot be
    // masked for 24h by a city-wide result cached under the old scope.
    const boundary = effectiveClubBoundary(club) as [number, number][][] | undefined
    const clubExclude = resolveClubExcludeBoundary(club)
    const scopeHash = createHash('sha1')
      .update(JSON.stringify({ filters, boundary, exclude: clubExclude ?? null }))
      .digest('hex')
      .slice(0, 12)
    const cacheKey = `${LISTINGS_CACHE_VERSION}:${req.params.slug}:${listingStatus}:${pageNum}:${resultsPerPage}:${includePins ? 'pins' : 'nopins'}:${scopeHash}`
    staleKey = `${cacheKey}:lastGood`

    const countOnly =
      req.query.countOnly === '1' || req.query.countOnly === 'true'
    if (countOnly && listingStatus === 'active') {
      const warmKey = `${LISTINGS_CACHE_VERSION}:${req.params.slug}:active:1:24:pins:${scopeHash}`
      for (const key of [warmKey, `${warmKey}:lastGood`]) {
        const warmHit = await withTimeout(
          listingsCache.get<ListingsPayload>(key),
          CACHE_IO_TIMEOUT_MS,
          undefined,
          'club listings cache get',
        )
        if (!warmHit) continue
        const payload = normalizeClubListingsPayload(warmHit, listingStatus)
        if (payload.stats) rememberClubHeadline(req.params.slug, payload.stats)
        return res.json({
          count: payload.count,
          stats: payload.stats ?? null,
          cached: true,
          countOnly: true,
        })
      }
      const cached = await resolveClubListingsFromCache(req.params.slug)
      if (cached) {
        if (cached.stats) rememberClubHeadline(req.params.slug, cached.stats)
        return res.json({
          count: cached.count,
          stats: cached.stats ?? null,
          cached: true,
          countOnly: true,
        })
      }
      const headline = readClubHeadline(req.params.slug)
      if (headline) {
        return res.json({
          count: headline.activeCount,
          stats: headline,
          cached: true,
          countOnly: true,
          headline: true,
        })
      }
    }

    const hit = await withTimeout(
      listingsCache.get<ListingsPayload>(cacheKey),
      CACHE_IO_TIMEOUT_MS,
      undefined,
      'club listings cache get',
    )
    if (hit) {
      const payload = normalizeClubListingsPayload(hit, listingStatus)
      if (listingStatus === 'active' && payload.stats) {
        rememberClubHeadline(req.params.slug, payload.stats)
      }
      return res.json({ ...payload, cached: true })
    }

    const params = buildRepliersParams(filters, {
      // One page size for the card page and the pin sweep, so page 2 continues
      // the same search instead of repeating page 1.
      resultsPerPage: includePins
        ? PIN_PAGE_SIZE
        : Math.min(Math.max(resultsPerPage * 3, CLUB_LISTINGS_PROBE_RPP), rppCap),
      boundary,
    })

    const result = await listingsService.search(params as any)
    let listings: unknown[] = (result as any)?.listings ?? []
    let count: number = (result as any)?.count ?? listings.length
    /** Raw Repliers polygon total (diagnostic only — not the public count). */
    const repliersCount: number = count

    // Post-filter to the club boundary (and out of the exclude boundary).
    // Repliers' map parameter is the primary scope; this ray-casting pass is
    // the guarantee that no non-club listing (e.g. a city-wide result such
    // as 911 NE 24th St on the Boca West page) can render in the grid. When
    // it drops anything, the Repliers total no longer describes the grid, so
    // report the filtered total instead — the count must match the grid.
    const filtered = filterListingsToClubBoundary(listings, {
      boundary,
      excludeBoundary: clubExclude,
      excludeNeighborhoods,
      excludeZips: droppedZips,
    })
    listings = (filtered.listings as unknown[]).filter(
      (row) => isClubListingRow(row, listingStatus) && isClubHomeListing(row),
    )

    // The same home can be listed in multiple MLS boards under different
    // mlsNumbers (e.g. Admirals Cove properties appearing in two boards).
    // Collapse those duplicates before display/counting.
    listings = dedupeListingsByAddress(listings)
    const requestedPool = filters.swimmingPool as string[] | undefined
    if (requestedPool?.length === 1 && requestedPool[0] === 'Y') {
      listings = listings.filter(listingHasPool)
    }
    count = listings.length
    const scopedListings = listings as Array<Record<string, unknown>>
    // One Repliers page already holds every match. Building pins from it
    // skips a second sweep of the same search.
    const repliersPages = (result as any)?.numPages ?? 1
    const searchIsComplete = repliersPages <= 1

    const pageOffset = (pageNum - 1) * resultsPerPage
    listings = scopedListings.slice(pageOffset, pageOffset + resultsPerPage)

    const pinResult = includePins
      ? searchIsComplete
        ? pinsFromRows(scopedListings)
        : await fetchClubPins({
            boundary,
            repliersFilters: filters,
            excludeBoundary: clubExclude,
            excludeNeighborhoods,
            excludeZips: droppedZips,
            startPage: 2,
            seed: scopedListings,
          })
      : undefined

    // `fetchClubPins` already deduplicates by address and computes the four-stat
    // block from the exact same rows, so count, median, DOM and $/sqft share
    // one source and cannot drift from each other.
    let pins = pinResult?.pins
    let stats = pinResult?.stats
    let filteredCount = pinResult ? pins!.length : count
    if (!pinResult && listingStatus === 'active' && !searchIsComplete) {
      const inventory = await fetchClubPins({
        boundary,
        repliersFilters: filters,
        excludeBoundary: clubExclude,
        excludeNeighborhoods,
        excludeZips: droppedZips,
      })
      filteredCount = inventory.stats.activeCount
      stats = inventory.stats
    }
    if (stats) {
      stats = {
        ...stats,
        activeCount: clubPolygonInventoryCount(listingStatus, repliersCount, stats.activeCount),
      }
    }

    const payload = {
      listings,
      count: clubPolygonInventoryCount(listingStatus, repliersCount, filteredCount),
      repliersCount,
      ...(pins ? { pins } : {}),
      ...(stats ? { stats } : {}),
    }
    if (stats && listingStatus === 'active') rememberClubHeadline(req.params.slug, stats)
    res.json({ ...payload, cached: false })
    void withTimeout(
      listingsCache.set(cacheKey, payload, LISTINGS_CACHE_TTL_MS),
      CACHE_IO_TIMEOUT_MS,
      undefined,
      'club listings cache set',
    )
    void withTimeout(
      listingsCache.set(staleKey, payload, LISTINGS_STALE_TTL_MS),
      CACHE_IO_TIMEOUT_MS,
      undefined,
      'club listings cache set',
    )
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      next(err)
      return
    }
    const lastGood = staleKey
      ? await withTimeout(
          listingsCache.get(staleKey),
          CACHE_IO_TIMEOUT_MS,
          undefined,
          'club listings cache get',
        )
      : undefined
    if (lastGood) {
      return res.json({ ...lastGood, cached: true, stale: true })
    }
    // A failed Repliers call is not "0 homes for sale".
    return res.status(503).json({
      unavailable: true,
      listings: [],
      count: null,
      pins: [],
      stats: null,
    })
  }
})

// Admin preview: fetch live listings for unsaved club form data
// Body: { repliersFilters?, boundary?, excludeBoundary?, resultsPerPage?, includePins? }
router.post('/preview-listings', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const {
      repliersFilters = {},
      boundary,
      excludeBoundary,
      resultsPerPage: rpp = 9,
      includePins = false,
    } = req.body as {
      repliersFilters?: Record<string, unknown>
      boundary?: [number, number][][]
      excludeBoundary?: [number, number][][]
      resultsPerPage?: number
      includePins?: boolean
    }

    const resultsPerPage = Math.min(Number(rpp) || 9, 24)

    const saleFilters = withClubSaleHomeClassFilters({
      ...repliersFilters,
      listingStatus: 'active',
    })
    const params = buildRepliersParams(saleFilters, {
      resultsPerPage: Math.min(
        Math.max(resultsPerPage * 3, CLUB_LISTINGS_PROBE_RPP),
        72,
      ),
      boundary: boundary ?? undefined,
    })

    const result = await listingsService.search(params as any)
    let listings: unknown[] = (result as any)?.listings ?? []
    let count: number = (result as any)?.count ?? listings.length

    // Apply the same include + exclude boundary post-filter as the live
    // club listings endpoint, so the admin preview cannot show non-club homes.
    const filtered = filterListingsToClubBoundary(listings, {
      boundary: effectiveClubBoundary({ boundary, repliersFilters }),
      excludeBoundary: excludeBoundary ?? undefined,
    })
    listings = (filtered.listings as unknown[]).filter(
      (row) => isClubForSaleRow(row) && isClubHomeListing(row),
    )
    count = listings.length

    listings = listings.slice(0, resultsPerPage)

    // The map plots every listing in the boundary, not just the page of cards.
    // Fetching that as a second full-payload request would roughly double the
    // response size, so it is a lean projection of the same scope — identical
    // to how the grid gets its rows, minus images/description/history.
    const pinResult = includePins
      ? await fetchClubPins({ boundary, repliersFilters: saleFilters, excludeBoundary })
      : undefined

    // Same contract as the live endpoint: the deduplicated, boundary-filtered
    // pin set is the authoritative total, not Repliers' raw `count` (which
    // still includes MLS duplicate records and IDX-withheld rows). Stats share
    // that same pin set so the preview numbers stay consistent.
    let pins = pinResult?.pins
    let stats = pinResult?.stats
    if (pinResult) count = pins.length

    res.json({ listings, count, ...(pins ? { pins } : {}), ...(stats ? { stats } : {}) })
  } catch (err) {
    next(err)
  }
})

/**
 * Public: listings for a subdivision.
 *
 * A subdivision has no stored repliersFilters of its own — it is defined by
 * the raw MLS spellings of its curation group plus the optional admin-drawn
 * boundary. Body-less GET with `?neighborhood=a&neighborhood=b`. When a
 * `boundary` is supplied it becomes the authoritative scope, and the named
 * neighborhood filters are only used as a fallback.
 */
router.get('/subdivision/listings', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const raw = req.query.neighborhood
    const neighborhoods: string[] = Array.isArray(raw)
      ? (raw as string[])
      : raw
        ? [raw as string]
        : []

    const resultsPerPage = Math.min(
      parseInt((req.query.resultsPerPage as string) || '9', 10),
      24,
    )

    // Parse optional admin-drawn polygons. When present, geo wins over spelling.
    let boundary: [number, number][][] | undefined
    let excludeBoundary: [number, number][][] | undefined
    try {
      if (typeof req.query.boundary === 'string' && req.query.boundary) {
        boundary = JSON.parse(req.query.boundary) as [number, number][][]
      }
      if (typeof req.query.excludeBoundary === 'string' && req.query.excludeBoundary) {
        excludeBoundary = JSON.parse(req.query.excludeBoundary) as [number, number][][]
      }
    } catch {
      return res.status(400).json({ error: 'Invalid boundary JSON' })
    }

    if (!neighborhoods.length && !boundary?.length) {
      return res.json({ listings: [], count: 0 })
    }

    const params = buildRepliersParams(
      boundary?.length ? {} : { neighborhood: neighborhoods },
      { resultsPerPage: Math.min(resultsPerPage * 3, 72), boundary },
    )

    const result = await listingsService.search(params as any)
    let listings: unknown[] = (result as any)?.listings ?? []

    // Post-filter by the include/exclude boundary exactly like club pages do,
    // so a subdivision page cannot render homes outside its drawn area.
    if (boundary?.length || excludeBoundary?.length) {
      const filtered = filterListingsToClubBoundary(listings, {
        boundary,
        excludeBoundary,
      })
      listings = filtered.listings
    }

    // The same home can be listed in multiple MLS boards under different
    // mlsNumbers. Collapse duplicates by normalized address before display and
    // counting so the subdivision grid matches the club page behavior.
    listings = dedupeListingsByAddress(listings)

    const sliced = listings.slice(0, resultsPerPage)
    const count = listings.length
    const stats = computeListingStats(listings as Array<Record<string, unknown>>)
    res.json({ listings: sliced, count, stats })
  } catch (err) {
    next(err)
  }
})

async function resolveClubListingsFromCache(
  slug: string,
): Promise<ListingsPayload | null> {
  const club = await findPublishedClubBySlug(slug)
  if (!club) return null

  const listingStatus = parseClubListingsStatus('active')
  const filters = withClubSaleHomeClassFilters({
    ...withCorrectedNeighborhoods(
      club.slug,
      (club.repliersFilters ?? {}) as Record<string, unknown> & {
        neighborhood?: string[] | null
      },
    ),
    listingStatus,
  }) as Record<string, unknown>
  const boundary = effectiveClubBoundary(club) as [number, number][][] | undefined
  const clubExclude = resolveClubExcludeBoundary(club)
  const scopeHash = createHash('sha1')
    .update(JSON.stringify({ filters, boundary, exclude: clubExclude ?? null }))
    .digest('hex')
    .slice(0, 12)

  const cacheKeys = [
    `${LISTINGS_CACHE_VERSION}:${club.slug}:${listingStatus}:1:24:pins:${scopeHash}`,
    `${LISTINGS_CACHE_VERSION}:${club.slug}:${listingStatus}:1:24:nopins:${scopeHash}`,
    `${LISTINGS_CACHE_VERSION}:${club.slug}:${listingStatus}:1:9:nopins:${scopeHash}`,
  ]

  for (const cacheKey of cacheKeys) {
    let hit: ListingsPayload | undefined
    for (const key of [cacheKey, `${cacheKey}:lastGood`]) {
      hit = await withTimeout(
        listingsCache.get<ListingsPayload>(key),
        CACHE_IO_TIMEOUT_MS,
        undefined,
        'club listings cache get',
      )
      if (hit && (typeof hit.count === 'number' || hit.stats)) break
    }
    if (!hit) continue
    return normalizeClubListingsPayload(hit, listingStatus)
  }

  return null
}

async function resolveClubHeadlineStats(
  slug: string,
): Promise<ClubHeadlineStats | null> {
  const fromMem = readClubHeadline(slug)
  if (fromMem) return fromMem

  const payload = await resolveClubListingsFromCache(slug)
  if (!payload) return null

  const headline: ClubHeadlineStats = {
    activeCount: payload.count,
    medianListPrice: payload.stats?.medianListPrice ?? null,
    avgDom: payload.stats?.avgDom ?? null,
    avgPricePerSqft: payload.stats?.avgPricePerSqft ?? null,
  }
  rememberClubHeadline(slug, headline)
  return headline
}

/** Polygon inventory count and median already computed for these clubs. No MLS call. */
router.get('/headline-stats', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const slugs = String(req.query.slugs ?? '')
      .split(',')
      .map((slug) => slug.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 40)
    const stats: Record<string, ClubHeadlineStats> = {}
    await Promise.all(
      slugs.map(async (slug) => {
        const row = await resolveClubHeadlineStats(slug)
        if (row) stats[slug] = row
      }),
    )
    res.set('Cache-Control', 'public, max-age=60')
    res.json({ stats })
  } catch (err) {
    next(err)
  }
})

// Public: get club by id
router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const svc = getService()
    const club = await svc.getClubById(req.params.id)
    res.json(club)
  } catch (err) {
    next(err)
  }
})

/**
 * Public: subdivisions belonging to a club.
 *
 * Powers the "Subdivisions in {club}" section on the club page. Applies the
 * parent-page content gate (published AND authored content), with a fallback
 * to every published subdivision so the section never renders empty by
 * accident.
 */
router.get('/:id/subdivisions', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const club = await getService().getClubById(req.params.id)
    const subdivisions = await mlsSubdivisionCurationService.listByClub(club.id)
    res.json({ subdivisions, total: subdivisions.length, clubSlug: club.slug })
  } catch (err) {
    next(err)
  }
})

function adminWriteMeta(req: Request) {
  const email = typeof req.user?.email === 'string' ? req.user.email : 'admin'
  return { actor: email, source: 'admin' as const }
}

// Admin: create club
router.post('/', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const svc = getService()
    const club = await svc.createClub(req.body, adminWriteMeta(req))
    res.status(201).json(club)
  } catch (err) {
    next(err)
  }
})

// Admin: update club
router.put('/:id', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const svc = getService()
    const club = await svc.updateClub(req.params.id, req.body, adminWriteMeta(req))
    res.json(club)
  } catch (err) {
    next(err)
  }
})

// Admin: delete club
router.delete('/:id', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const svc = getService()
    await svc.deleteClub(req.params.id)
    res.json({ success: true })
  } catch (err) {
    next(err)
  }
})

export default router
