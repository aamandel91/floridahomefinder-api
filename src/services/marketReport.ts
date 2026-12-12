/**
 * Market Report engine.
 *
 * Runs comprehensive market analysis for any geographic + property scope,
 * fetching Repliers market stats plus sample active and recently sold listings
 * with photos.  Also supports side-by-side Market Comparison (two scopes).
 */

import { repliersListings as repliersListingsInstance } from './instances.js'
import { statsService } from './instances.js'
import type { CountyStatsResult } from './stats.js'
import { RplLastStatus, RplStandardStatus, RplStatus } from '../types/repliers.js'

// ─── Types ────────────────────────────────────────────────────────────────────

export interface MarketReportFilters {
  /** Human-readable label shown in the report header. */
  label: string
  /** Descriptive slug used as the cache key (auto-generated if omitted). */
  slug?: string

  // ── Geography ──────────────────────────────────────────────────────────────
  city?: string[]
  zip?: string[]
  area?: string[]
  neighborhood?: string[]
  /**
   * Repliers locationId values – supports school districts, MLS location ids,
   * etc.  Mirrors the chip-based locationId flow on the search page.
   */
  locationId?: string[]

  // ── Property characteristics ───────────────────────────────────────────────
  /**
   * Repliers style values, e.g. ['Single Family Residence', 'Condominium'].
   * Mirrors the homeTypes → style mapping on the search page.
   */
  style?: string[]
  /** Repliers class values, e.g. ['residential', 'condo']. */
  propertyClass?: string[]
  minPrice?: number
  maxPrice?: number
  minBeds?: number
  maxBeds?: number
  minBaths?: number
  maxBaths?: number
  minSqft?: number
  maxSqft?: number
  minYearBuilt?: number
  maxYearBuilt?: number
}

export interface SampleListing {
  mlsNumber?: string
  address: string
  price: number
  beds?: number
  baths?: number
  sqft?: number
  yearBuilt?: number
  daysOnMarket?: number
  soldDate?: string
  listDate?: string
  status: string
  /** First photo URL (CDN). */
  photoUrl?: string
  /** Up to 5 photo URLs for the report gallery. */
  photoUrls?: string[]
  lat?: number
  long?: number
  pricePerSqft?: number
}

export interface MarketReportResult {
  label: string
  filters: MarketReportFilters
  stats: CountyStatsResult
  activeListings: SampleListing[]
  soldListings: SampleListing[]
  generatedAt: string
}

export interface MarketComparisonResult {
  markets: [MarketReportResult, MarketReportResult]
  generatedAt: string
}

// ─── Board IDs ─────────────────────────────────────────────────────────────────

const BOARD_IDS: number[] = (() => {
  const raw = process.env['APP_DEFAULTS_BOARDIDS'] ?? '175,177'
  return raw.split(',').map(Number).filter(Boolean)
})()

// ─── Helpers ───────────────────────────────────────────────────────────────────

function formatAddress(address: Record<string, unknown> | undefined): string {
  if (!address) return 'Address on file'
  const street = [
    address['streetNumber'],
    address['streetDirectionPrefix'] || address['streetDirection'],
    address['streetName'],
    address['streetSuffix'],
  ]
    .filter(Boolean)
    .map(String)
    .join(' ')
  const unit = address['unitNumber'] || address['unitNum']
  const city = address['city'] ? String(address['city']) : ''
  const zip = address['zip'] || address['postalCode']
  return [
    unit ? `${street} #${unit}` : street,
    city,
    zip ? String(zip) : '',
  ]
    .filter(Boolean)
    .join(', ') || 'Address on file'
}

function photoUrls(images: unknown, max = 5): string[] {
  if (!Array.isArray(images)) return []
  return images
    .slice(0, max)
    .map((img) => {
      if (typeof img !== 'string' || !img) return ''
      return img.startsWith('http') ? img : `https://cdn.repliers.io/${img}?class=medium`
    })
    .filter(Boolean)
}

function mapListing(l: unknown, isSold: boolean): SampleListing {
  const listing = l as Record<string, unknown>
  const details = (listing.details ?? {}) as Record<string, unknown>
  const map = (listing.map ?? {}) as Record<string, unknown>
  const address = (listing.address ?? {}) as Record<string, unknown>
  const imgs = photoUrls(listing.images, 5)

  const price = isSold
    ? parseFloat(String(listing.soldPrice ?? 0))
    : parseFloat(String(listing.listPrice ?? listing.price ?? 0))
  const sqft = parseFloat(String(details.sqft ?? details.grossArea ?? 0)) || undefined
  const beds = parseFloat(String(details.numBedrooms ?? details.numBeds ?? 0)) || undefined
  const baths = parseFloat(String(details.numBathrooms ?? details.numBaths ?? 0)) || undefined
  const yearBuilt = parseInt(String(details.yearBuilt ?? 0), 10) || undefined
  const dom = parseInt(String(details.daysOnMarket ?? listing.daysOnMarket ?? 0), 10) || undefined
  const lat = parseFloat(String(map.latitude ?? map.lat ?? 0)) || undefined
  const long = parseFloat(String(map.longitude ?? map.long ?? 0)) || undefined
  const ppsf = sqft && price ? Math.round(price / sqft) : undefined

  return {
    mlsNumber: listing.mlsNumber ? String(listing.mlsNumber) : undefined,
    address: formatAddress(address),
    price,
    beds,
    baths,
    sqft,
    yearBuilt,
    daysOnMarket: dom,
    soldDate: listing.soldDate ? String(listing.soldDate) : undefined,
    listDate: listing.listDate ? String(listing.listDate) : undefined,
    status: isSold ? 'sold' : 'active',
    photoUrl: imgs[0],
    photoUrls: imgs,
    lat,
    long,
    pricePerSqft: ppsf,
  }
}

/** Build Repliers geo + property params from filters (shared by active and sold queries). */
function buildGeoAndPropParams(filters: MarketReportFilters): Record<string, unknown> {
  const geo: Record<string, unknown> = {}
  if (filters.city?.length) geo['city'] = filters.city
  if (filters.zip?.length) geo['zip'] = filters.zip
  if (filters.area?.length) geo['area'] = filters.area
  if (filters.neighborhood?.length) geo['neighborhood'] = filters.neighborhood
  if (filters.locationId?.length) geo['locationId'] = filters.locationId

  const prop: Record<string, unknown> = {}
  if (filters.style?.length) prop['style'] = filters.style
  if (filters.propertyClass?.length) prop['class'] = filters.propertyClass
  if (filters.minPrice != null) prop['minPrice'] = filters.minPrice
  if (filters.maxPrice != null) prop['maxPrice'] = filters.maxPrice
  if (filters.minBeds != null) prop['minBeds'] = filters.minBeds
  if (filters.maxBeds != null) prop['maxBeds'] = filters.maxBeds
  if (filters.minBaths != null) prop['minBaths'] = filters.minBaths
  if (filters.maxBaths != null) prop['maxBaths'] = filters.maxBaths
  if (filters.minSqft != null) prop['minSqft'] = filters.minSqft
  if (filters.maxSqft != null) prop['maxSqft'] = filters.maxSqft
  if (filters.minYearBuilt != null) prop['minYearBuilt'] = filters.minYearBuilt
  if (filters.maxYearBuilt != null) prop['maxYearBuilt'] = filters.maxYearBuilt

  return { ...geo, ...prop }
}

async function fetchSampleActive(filters: MarketReportFilters, limit = 9): Promise<SampleListing[]> {
  try {
    const params = {
      boardId: BOARD_IDS,
      type: 'sale',
      standardStatus: [RplStandardStatus.Active, RplStandardStatus.ComingSoon],
      resultsPerPage: limit,
      sortBy: 'updatedOnDesc',
      fields: 'mlsNumber,listPrice,address,details,map,images,listDate',
      ...buildGeoAndPropParams(filters),
    }
    const resp = await repliersListingsInstance.search(params as any)
    const listings = ((resp as any).listings ?? []) as unknown[]
    return listings.map((l) => mapListing(l, false))
  } catch (err) {
    console.error('[marketReport] fetchSampleActive error:', err instanceof Error ? err.message : err)
    return []
  }
}

async function fetchSampleSold(filters: MarketReportFilters, limit = 9): Promise<SampleListing[]> {
  const minDate = new Date()
  minDate.setMonth(minDate.getMonth() - 6)
  const soldMinDate = minDate.toISOString().split('T')[0]

  try {
    const params = {
      boardId: BOARD_IDS,
      type: 'sale',
      status: [RplStatus.U],
      lastStatus: [RplLastStatus.Sld],
      minSoldDate: soldMinDate,
      resultsPerPage: limit,
      sortBy: 'soldDateDesc',
      fields: 'mlsNumber,soldPrice,listPrice,address,details,map,images,soldDate',
      ...buildGeoAndPropParams(filters),
    }
    const resp = await repliersListingsInstance.search(params as any)
    const listings = ((resp as any).listings ?? []) as unknown[]
    return listings.map((l) => mapListing(l, true))
  } catch (err) {
    console.error('[marketReport] fetchSampleSold error:', err instanceof Error ? err.message : err)
    return []
  }
}

function filtersToSlug(filters: MarketReportFilters): string {
  if (filters.slug) return filters.slug
  const parts: string[] = []
  if (filters.city?.length) parts.push(filters.city.join('-'))
  if (filters.zip?.length) parts.push(filters.zip.join('-'))
  if (filters.area?.length) parts.push(filters.area.join('-'))
  if (filters.locationId?.length) parts.push('loc-' + filters.locationId.join('-'))
  if (filters.style?.length) parts.push(filters.style.map((s) => s.replace(/\s+/g, '')).join('-'))
  return parts.join('_').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'market'
}

/** Build the `MarketStatsScope` passed to StatsService from report filters. */
function toStatsScope(filters: MarketReportFilters) {
  return {
    city: filters.city,
    zip: filters.zip,
    area: filters.area,
    neighborhood: filters.neighborhood,
    locationId: filters.locationId,
    minPrice: filters.minPrice,
    maxPrice: filters.maxPrice,
    propertyClass: filters.propertyClass,
    style: filters.style,
  }
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Run a market report for the given filters.
 * Fetches market stats (12 months) + sample active + sold listings with photos.
 * Does NOT persist — call createMarketReport to save.
 */
export async function runMarketReport(filters: MarketReportFilters): Promise<MarketReportResult> {
  const slug = filtersToSlug(filters)
  const scope = toStatsScope(filters)

  const hasGeo =
    (filters.city?.length ?? 0) > 0 ||
    (filters.zip?.length ?? 0) > 0 ||
    (filters.area?.length ?? 0) > 0 ||
    (filters.neighborhood?.length ?? 0) > 0 ||
    (filters.locationId?.length ?? 0) > 0

  if (!hasGeo) {
    throw new Error('NO_GEOGRAPHY: Provide at least one of city, zip, area, neighborhood, or locationId')
  }

  const [stats, activeListings, soldListings] = await Promise.all([
    statsService.computeMarketReport(filters.label, slug, scope),
    fetchSampleActive(filters),
    fetchSampleSold(filters),
  ])

  return {
    label: filters.label,
    filters,
    stats,
    activeListings,
    soldListings,
    generatedAt: new Date().toISOString(),
  }
}

/**
 * Run a side-by-side comparison of two markets.
 * Does NOT persist — call createMarketComparison to save.
 */
export async function runMarketComparison(
  filtersA: MarketReportFilters,
  filtersB: MarketReportFilters,
): Promise<MarketComparisonResult> {
  const [marketA, marketB] = await Promise.all([
    runMarketReport(filtersA),
    runMarketReport(filtersB),
  ])

  return {
    markets: [marketA, marketB],
    generatedAt: new Date().toISOString(),
  }
}
