/**
 * Comparative Market Analysis (CMA) engine.
 *
 * Comp selection (Ruuster-style defaults):
 *  1. Same property type / style family, sale only (never lease), timeshares excluded
 *  2. Default 0.75 mi, sold last 12 months, living area ±15% (widens to ±20%, never more)
 *  3. Score by distance, size, age, beds/baths; keep top maxComps
 *  4. If below minComps, widen radius → sold window → living-area band
 *
 * Valuation: weighted median of comp prices adjusted for size, baths, garage, lot, age and pool (see ADJ).
 * Range is size-normalized IQR of top comps, capped by confidence (±3–12%).
 */

import config from '../config.js'
import { RplLastStatus, RplStatus } from '../types/repliers.js'
import { buildEstimateRange } from './cmaRange.js'
import { repliersListings as repliersListingsInstance } from './instances.js'

export { buildEstimateRange }

// ─── Types ────────────────────────────────────────────────────────────────────

export interface CmaAddress {
  /** Full free-text address — used when individual fields are not parsed */
  fullText?: string
  streetNumber?: string
  streetName?: string
  streetSuffix?: string
  unitNumber?: string
  city?: string
  zip?: string
  state?: string
}

export interface CmaDetails {
  propertyType?: string
  numBedrooms?: number
  numBathrooms?: number
  sqft?: number
  yearBuilt?: number
  swimmingPool?: string
  /** 55+ community (from the home's MLS listing or the owner). */
  seniorCommunity?: boolean
  /** Lot size in sq ft (MLS listing or county record). */
  lotSqft?: number
  garageSpaces?: number
}

export interface CmaSearchOptions {
  /** Starting search radius in miles (default 0.75). */
  radiusMiles?: number
  /** Sold-within window in months (default 6). */
  soldMonths?: number
  /** Living-area band as a fraction, e.g. 0.15 = ±15% (default 0.15, max 0.20). */
  livingAreaPct?: number
  /**
   * When true, annotate each returned comp with public-record sqft/year and
   * mismatch flags (admin / MCP). Off by default — avoids N upstream calls on
   * every consumer estimate.
   */
  publicRecordSanity?: boolean
  /** Minimum distinct comps before widening stops helping (default 3). */
  minComps?: number
  /** Max comps returned in the public comparables list (default 6). */
  maxComps?: number
  /** When true, widen radius / sold window / size band if sparse (default true). */
  autoWiden?: boolean
}

export interface CmaInput {
  address: CmaAddress
  details: CmaDetails
  // Optional pre-resolved coords (from frontend autosuggest)
  lat?: number
  long?: number
  options?: CmaSearchOptions
}

/** Public comparable returned to API / email / results UI (top scored sales). */
export interface CmaComparable {
  mlsNumber?: string
  address: string
  soldPrice: number
  beds?: number
  baths?: number
  sqft?: number
  yearBuilt?: number
  soldDate?: string
  distanceMi?: number
  photoUrl?: string
  score: number
  lat?: number
  long?: number
  /** Present when `options.publicRecordSanity` was requested. */
  publicRecordSanity?: {
    recordSqft: number | null
    recordYearBuilt: number | null
    sqftMismatch: boolean
    yearMismatch: boolean
    flags: string[]
  }
}

export interface CmaSearchMeta {
  radiusMiles: number
  soldMonths: number
  livingAreaPct: number
  widened: string[]
  minComps: number
  maxComps: number
}

export interface CmaResult {
  value: number
  low: number
  high: number
  confidence: number   // 0–100
  /** Uncapped size-adjusted comp spread (IQR half-width / value). */
  dispersionPct?: number
  comparablesUsed: number
  pricePerSqft?: number
  comparables: CmaComparable[]
  /** Resolved subject coords (useful for subscriptions). */
  lat?: number
  long?: number
  search: CmaSearchMeta
}

// ─── Defaults ─────────────────────────────────────────────────────────────────

const DEFAULT_RADIUS = 0.75
// 12 months, not 6: on 2,034 Beaches sales (Sep-Dec 2026, comps sold before
// each sale) the median miss fell 11.4% -> 10.6% and within-10% rose 45% -> 47%.
const DEFAULT_SOLD_MONTHS = 12
// Andy (2026-12-16): size band ±15%, widen to ±20% if needed, never more.
const DEFAULT_LIVING_AREA_PCT = 0.15
const MAX_LIVING_AREA_PCT = 0.2
const DEFAULT_MIN_COMPS = 3
const DEFAULT_MAX_COMPS = 6

/** Radius widen ladder (miles). */
const RADIUS_LADDER = [0.75, 1, 2, 3, 5] as const
/** Sold-window widen ladder (months). */
const SOLD_MONTHS_LADDER = [6, 12] as const
/** Living-area band widen ladder. */
const LIVING_AREA_LADDER = [0.15, 0.2] as const

// ─── Property type → Repliers style ───────────────────────────────────────────

/**
 * Map subject propertyType / style labels to Repliers `style` values.
 * Mirrors families in config/subTypes.ts (sale subtypes only).
 */
export function stylesForPropertyType(propertyType?: string): string[] | undefined {
  if (!propertyType) return undefined
  const t = propertyType.toLowerCase().trim()

  if (
    t === 'residential' ||
    t.includes('single family') ||
    t === 'detached' ||
    t === 'house' ||
    t === 'sfr'
  ) {
    return ['Single Family Residence']
  }
  if (t.includes('condo') || t === 'apartment' || t.includes('cooperative')) {
    return ['Condominium', 'Apartment', 'Stock Cooperative']
  }
  if (t.includes('town')) {
    return ['Townhouse']
  }
  if (t.includes('villa')) {
    return ['Villa']
  }
  if (
    t.includes('multi') ||
    t.includes('duplex') ||
    t.includes('triplex') ||
    t.includes('quad')
  ) {
    return ['Multi Family', 'Duplex', 'Triplex', 'Quadruplex']
  }
  // Unknown label — do not force a style filter (still sale-only + exclusions).
  return undefined
}

// ─── Geocoding ────────────────────────────────────────────────────────────────

async function geocode(addr: CmaAddress): Promise<{ lat: number; long: number } | null> {
  const query = addr.fullText ?? [
    addr.streetNumber,
    addr.streetName,
    addr.streetSuffix,
    addr.city,
    addr.state ?? 'FL',
    addr.zip,
  ].filter(Boolean).join(' ')

  const url =
    `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json` +
    `?access_token=${config.mapbox.access_token}` +
    `&country=US&types=address&limit=1` +
    `&proximity=${config.repliers.autosuggest.long ?? '-80.1373'},${config.repliers.autosuggest.lat ?? '26.1224'}`

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(8000) })
    if (!res.ok) return null
    const data = await res.json() as { features?: Array<{ center: [number, number] }> }
    const feat = data.features?.[0]
    if (!feat) return null
    const [lng, lat] = feat.center
    return { lat, long: lng }
  } catch {
    return null
  }
}

// ─── Haversine distance (miles) ───────────────────────────────────────────────

function haversine(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 3958.8 // Earth radius in miles
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLon = ((lon2 - lon1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
    Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLon / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

// ─── Similarity score (0–1, higher = more similar) ────────────────────────────

function similarityScore(
  comp: ComparableProperty,
  subject: CmaDetails,
  subjectCoords: { lat: number; long: number },
): number {
  let score = 1.0

  // Distance penalty (exponential decay, 0.5 at 0.5 miles, ~0.1 at 2 miles)
  if (comp.lat !== undefined && comp.long !== undefined) {
    const miles = haversine(subjectCoords.lat, subjectCoords.long, comp.lat, comp.long)
    score *= Math.exp(-1.2 * miles)
  }

  // How long ago it sold (fresher = better)
  if (comp.soldDate) {
    const soldMs = Date.parse(comp.soldDate)
    if (Number.isFinite(soldMs)) {
      const monthsAgo = (Date.now() - soldMs) / (30.44 * 24 * 60 * 60 * 1000)
      if (monthsAgo <= 3) score *= 1.0
      else if (monthsAgo <= 6) score *= 0.92
      else if (monthsAgo <= 12) score *= 0.8
      else score *= 0.65
    }
  }

  // Bedroom match
  if (subject.numBedrooms !== undefined && comp.beds !== undefined) {
    const diff = Math.abs(subject.numBedrooms - comp.beds)
    score *= diff === 0 ? 1.0 : diff === 1 ? 0.75 : 0.4
  }

  // Bathroom match
  if (subject.numBathrooms !== undefined && comp.baths !== undefined) {
    const diff = Math.abs(subject.numBathrooms - comp.baths)
    score *= diff === 0 ? 1.0 : diff <= 1 ? 0.8 : 0.5
  }

  // Sqft match (within 30% = no penalty, beyond 50% = heavy penalty)
  if (subject.sqft && comp.sqft) {
    const ratio = comp.sqft / subject.sqft
    if (ratio >= 0.7 && ratio <= 1.3) {
      score *= 1.0
    } else if (ratio >= 0.5 && ratio <= 1.5) {
      score *= 0.7
    } else {
      score *= 0.35
    }
  }

  // Year built match (within 10 years = no penalty)
  if (subject.yearBuilt && comp.yearBuilt) {
    const diff = Math.abs(subject.yearBuilt - comp.yearBuilt)
    if (diff <= 10) score *= 1.0
    else if (diff <= 20) score *= 0.9
    else if (diff <= 35) score *= 0.75
    else score *= 0.55
  }

  // Property type match
  if (subject.propertyType && comp.propertyType) {
    const sType = subject.propertyType.toLowerCase()
    const cType = comp.propertyType.toLowerCase()
    // MLS comps say "Residential" (the umbrella) for every home, so also match
    // the subject's label (e.g. "Single Family") against the comp's style.
    const sameStyle = comp.style != null && (stylesForPropertyType(subject.propertyType)?.includes(comp.style) ?? false)
    if (sType === cType || sameStyle) score *= 1.0
    else if (bothResidential(sType, cType)) score *= 0.85
    else score *= 0.4
  }

  return Math.max(0, score)
}

function bothResidential(a: string, b: string): boolean {
  const res = ['residential', 'single family', 'detached']
  return res.some(t => a.includes(t)) && res.some(t => b.includes(t))
}

// ─── Comparable shape ─────────────────────────────────────────────────────────

interface ComparableProperty {
  mlsNumber?: string
  address?: string
  soldPrice: number
  sqft?: number
  beds?: number
  baths?: number
  yearBuilt?: number
  propertyType?: string
  style?: string
  lat?: number
  long?: number
  soldDate?: string
  photoUrl?: string
  /** Dedup key: street + unit + city + zip (lowered). */
  addressKey?: string
  /** MLS PoolPrivateYN; undefined when the MLS left it blank. */
  pool?: boolean
  /** MLS SeniorCommunityYN. */
  senior?: boolean
  /** Lot size in sq ft. */
  lotSqft?: number
  garageSpaces?: number
}

function formatListingAddress(address: Record<string, unknown> | undefined): string {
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
  const parts = [
    unit ? `${street} #${unit}` : street,
    city,
    zip ? String(zip) : '',
  ].filter(Boolean)
  return parts.join(', ') || 'Address on file'
}

function addressDedupKey(address: Record<string, unknown> | undefined): string | undefined {
  if (!address) return undefined
  const parts = [
    address['streetNumber'],
    address['streetName'],
    address['streetSuffix'],
    address['unitNumber'] || address['unitNum'],
    address['city'],
    address['zip'] || address['postalCode'],
  ]
    .map((p) => String(p || '').trim().toLowerCase())
    .filter(Boolean)
  return parts.length ? parts.join('|') : undefined
}

function firstPhotoUrl(images: unknown): string | undefined {
  if (!Array.isArray(images) || !images.length) return undefined
  const first = images[0]
  if (typeof first !== 'string' || !first) return undefined
  return first.startsWith('http') ? first : `https://cdn.repliers.io/${first}?class=medium`
}

// ─── Repliers sold listings query ─────────────────────────────────────────────

// Board IDs from env defaults
export const CMA_BOARD_IDS: number[] = (() => {
  const raw = process.env['APP_DEFAULTS_BOARDIDS'] ?? '175,177'
  return raw.split(',').map(Number).filter(Boolean)
})()

interface FetchParams {
  radiusMiles: number
  soldMonths: number
  livingAreaPct: number
  /** Nearest sales first, so a wide search still holds every close sale. */
  nearestFirst?: boolean
}

async function fetchComparables(
  coords: { lat: number; long: number },
  details: CmaDetails,
  fetch: FetchParams,
): Promise<ComparableProperty[]> {
  const minDate = new Date()
  minDate.setMonth(minDate.getMonth() - fetch.soldMonths)
  const soldMinDate = minDate.toISOString().split('T')[0] as `${number}-${number}-${number}`

  const params: Record<string, unknown> = {
    boardId: CMA_BOARD_IDS,
    type: 'sale',
    status: [RplStatus.U],
    lastStatus: [RplLastStatus.Sld],
    minSoldDate: soldMinDate,
    lat: String(coords.lat),
    long: String(coords.long),
    radius: fetch.radiusMiles,
    // Repliers reads `radius` in km unless radiusUnit is set.
    radiusUnit: 'mi',
    resultsPerPage: 50,
    fields: 'mlsNumber,soldPrice,listPrice,address,details,map,boardId,soldDate,lastStatus,images,raw.PoolPrivateYN,raw.SeniorCommunityYN,lot,raw.LotSizeSquareFeet',
    displayInternetEntireListing: 'Y',
  }
  if (fetch.nearestFirst) params.sortBy = 'distanceAsc'

  const styles = stylesForPropertyType(details.propertyType)
  if (styles?.length) {
    params.style = styles
  }

  // Narrow by beds/baths if provided
  if (details.numBedrooms !== undefined) {
    params.minBeds = Math.max(1, details.numBedrooms - 1)
    params.maxBeds = details.numBedrooms + 1
  }
  if (details.numBathrooms !== undefined) {
    params.minBaths = Math.max(1, details.numBathrooms - 1)
    params.maxBaths = details.numBathrooms + 1
  }

  // Living-area band
  if (details.sqft) {
    const pct = fetch.livingAreaPct
    params.minSqft = Math.floor(details.sqft * (1 - pct))
    params.maxSqft = Math.ceil(details.sqft * (1 + pct))
  }

  try {
    const resp = await repliersListingsInstance.search(
      params as Parameters<typeof repliersListingsInstance.search>[0],
    )
    const listings = (resp as { listings?: unknown[] }).listings ?? []
    return dedupeComps(listings.map(mapComp).filter((c) => c.soldPrice > 0))
  } catch {
    // Not "no comps": the sales data could not be reached.
    throw new Error('COMPS_UNAVAILABLE')
  }
}

/**
 * Same home on overlapping boards (175/177): keep the most recent sale.
 * Prefer addressKey; fall back to mlsNumber.
 */
function dedupeComps(comps: ComparableProperty[]): ComparableProperty[] {
  const byKey = new Map<string, ComparableProperty>()

  for (const c of comps) {
    const key = c.addressKey || (c.mlsNumber ? `mls:${c.mlsNumber}` : undefined)
    if (!key) {
      // No key — keep as-is under a unique slot
      byKey.set(`anon:${byKey.size}:${c.soldPrice}`, c)
      continue
    }
    const existing = byKey.get(key)
    if (!existing) {
      byKey.set(key, c)
      continue
    }
    const existingDate = existing.soldDate ? Date.parse(existing.soldDate) : 0
    const nextDate = c.soldDate ? Date.parse(c.soldDate) : 0
    if (nextDate >= existingDate) {
      byKey.set(key, c)
    }
  }

  return Array.from(byKey.values())
}

function mapComp(l: unknown): ComparableProperty {
  const listing = l as Record<string, unknown>
  const details = (listing.details ?? {}) as Record<string, unknown>
  const map = (listing.map ?? {}) as Record<string, unknown>
  const address = (listing.address ?? {}) as Record<string, unknown>

  const soldPrice = parseFloat(String(listing.soldPrice ?? 0))
  const extras = (listing.raw ?? listing.mlsExtras ?? {}) as Record<string, unknown>
  const sqft = parseFloat(String(details.sqft ?? details.grossArea ?? 0)) || undefined
  const beds = parseFloat(String(details.numBedrooms ?? details.numBeds ?? 0)) || undefined
  const baths = parseFloat(String(details.numBathrooms ?? details.numBaths ?? 0)) || undefined
  const yearBuilt = parseInt(String(details.yearBuilt ?? 0), 10) || undefined
  const propertyType = String(details.propertyType ?? listing.propertyType ?? '')
  const style = details.style != null ? String(details.style) : undefined
  const lat = parseFloat(String(map.latitude ?? map.lat ?? 0)) || undefined
  const long = parseFloat(String(map.longitude ?? map.long ?? 0)) || undefined
  const mlsNumber = listing.mlsNumber ? String(listing.mlsNumber) : undefined
  const soldDate = listing.soldDate ? String(listing.soldDate) : undefined

  return {
    mlsNumber,
    address: formatListingAddress(address),
    addressKey: addressDedupKey(address),
    soldPrice,
    sqft,
    beds,
    baths,
    yearBuilt,
    propertyType,
    style,
    lat,
    long,
    soldDate,
    photoUrl: firstPhotoUrl(listing.images),
    pool: yesNo(extras['PoolPrivateYN']),
    senior: yesNo(extras['SeniorCommunityYN']),
    lotSqft: lotSqftOf(listing.lot, extras['LotSizeSquareFeet']),
    garageSpaces: Number.isFinite(parseFloat(String(details.numGarageSpaces)))
      ? parseFloat(String(details.numGarageSpaces))
      : undefined,
  }
}

/** Lot in sq ft from Repliers `lot` (acres first, then size) or the MLS field. */
export function lotSqftOf(lot: unknown, mlsLotSqft?: unknown): number | undefined {
  const l = (lot ?? {}) as Record<string, unknown>
  const acres = parseFloat(String(l.acres ?? ''))
  if (acres > 0) return Math.round(acres * 43_560)
  const size = parseFloat(String(l.size ?? '').replace(/,/g, ''))
  if (size > 0) return Math.round(size)
  const raw = parseFloat(String(mlsLotSqft ?? '').replace(/,/g, ''))
  return raw > 0 ? Math.round(raw) : undefined
}

function yesNo(value: unknown): boolean | undefined {
  const v = String(value ?? '').trim().toLowerCase()
  if (v === 'true' || v === 'y' || v === 'yes') return true
  if (v === 'false' || v === 'n' || v === 'no') return false
  return undefined
}

/**
 * Private pool from the form's pool answer: undefined when not answered.
 * Community / association pools alone don't count.
 */
export function hasPrivatePool(answer?: string): boolean | undefined {
  const v = (answer ?? '').trim().toLowerCase()
  if (!v) return undefined
  if (v === 'none') return false
  if (v.includes('private')) return true
  return !v.includes('community') && !v.includes('association')
}

/**
 * A private pool adds ~5%: on 2,034 Beaches sales (Sep-Dec 2026) shifting a
 * comp's $/sqft 5% when only one of the two has a pool cut the median miss
 * 10.5% -> 10.2% (3% and 10% did less). Waterfront was tested the same way and
 * made it worse (canal vs ocean vs lake vary too much), so it is not adjusted.
 */
export const POOL_ADJUSTMENT = 0.05

/**
 * 55+ homes are valued only from 55+ sales, and others only from non-55+
 * sales, when at least 3 such comps exist. Backtest (same 2,034 sales): 55+
 * homes 10.2% -> 9.6% median miss, bias +2.5% -> +0.1%. Unknown subject: all.
 */
export function sameSeniorComps<T extends { senior?: boolean }>(comps: T[], subjectSenior?: boolean): T[] {
  if (subjectSenior === undefined) return comps
  const same = comps.filter((c) => c.senior === subjectSenior)
  return same.length >= 3 ? same : comps
}

export function poolFactor(subjectPool: boolean | undefined, compPool: boolean | undefined): number {
  if (subjectPool === undefined || compPool === undefined || subjectPool === compPool) return 1
  return subjectPool ? 1 + POOL_ADJUSTMENT : 1 - POOL_ADJUSTMENT
}

/**
 * Per-comp dollar adjustments, Ruuster-CMA style, with Andy's rules
 * (2026-12-16): size at 50% of the comps' median $/sqft but only past the
 * first 100 sq ft of difference, 2.5% of the median comp price per full bath,
 * 1.5% per garage space; plus lot (capped 5%), age (capped 5%) and pool 5%.
 * Value = weighted median of the adjusted prices.
 * Backtest (2,041 Beaches sales Sep-Dec 2026, comps sold before each sale):
 * 9.6% median miss, 51% within 10% (10.1% with $/sqft x size, and 10.1%
 * with a weighted average of the adjusted prices).
 */
export const ADJ = {
  /** Share of the comps' median $/sqft per sq ft of size difference. */
  sqftRate: 0.5,
  /** Size differences up to this many sq ft get no adjustment. */
  sqftFree: 100,
  /** Of the comps' median price, per full bath. */
  fullBathPct: 0.025,
  /** Of the comps' median price, per garage space. */
  garagePct: 0.015,
  /** Share of the comps' median price per lot sq ft. */
  lotRate: 0.1,
  /** Of the comp's price, per year of age. */
  yearPct: 0.0025,
  /** Lot and age adjustments are each capped at this share of the comp's price. */
  capPct: 0.05,
} as const

function median(values: number[]): number | undefined {
  if (!values.length) return undefined
  const v = [...values].sort((a, b) => a - b)
  const m = Math.floor(v.length / 2)
  return v.length % 2 ? v[m] : (v[m - 1]! + v[m]!) / 2
}

const clamp = (v: number, cap: number) => Math.max(-cap, Math.min(cap, v))

/** Each comp's sold price adjusted to the subject's size, baths, lot, age and pool. */
export function adjustCompPrices(
  comps: Array<Pick<ComparableProperty, 'soldPrice' | 'sqft' | 'baths' | 'lotSqft' | 'yearBuilt' | 'pool' | 'garageSpaces'>>,
  subject: Pick<CmaDetails, 'sqft' | 'numBathrooms' | 'lotSqft' | 'yearBuilt' | 'garageSpaces'> & { pool?: boolean },
): number[] {
  const medPpsf = median(comps.filter((c) => c.sqft).map((c) => c.soldPrice / c.sqft!))
  const medPrice = median(comps.map((c) => c.soldPrice)) ?? 0
  const medPerLotSqft = median(comps.filter((c) => c.lotSqft).map((c) => c.soldPrice / c.lotSqft!))
  return comps.map((c) => {
    let v = c.soldPrice
    const cap = ADJ.capPct * c.soldPrice
    if (medPpsf && subject.sqft && c.sqft) {
      const diff = subject.sqft - c.sqft
      v += ADJ.sqftRate * medPpsf * Math.sign(diff) * Math.max(0, Math.abs(diff) - ADJ.sqftFree)
    }
    if (subject.numBathrooms && c.baths) {
      v += ADJ.fullBathPct * medPrice * (Math.floor(subject.numBathrooms) - Math.floor(c.baths))
    }
    if (subject.garageSpaces != null && c.garageSpaces != null) {
      v += ADJ.garagePct * medPrice * (subject.garageSpaces - c.garageSpaces)
    }
    if (medPerLotSqft && subject.lotSqft && c.lotSqft) {
      v += clamp(ADJ.lotRate * medPerLotSqft * (subject.lotSqft - c.lotSqft), cap)
    }
    if (subject.yearBuilt && c.yearBuilt) {
      v += clamp(ADJ.yearPct * c.soldPrice * (subject.yearBuilt - c.yearBuilt), cap)
    }
    v += c.soldPrice * (poolFactor(subject.pool, c.pool) - 1)
    return v
  })
}

// ─── Core estimate calculator ─────────────────────────────────────────────────

/** Value where the running weight first reaches half the total. */
export function weightedMedian(items: Array<{ value: number; weight: number }>): number {
  const sorted = [...items].sort((a, b) => a.value - b.value)
  const half = sorted.reduce((s, x) => s + x.weight, 0) / 2
  let acc = 0
  for (const x of sorted) {
    acc += x.weight
    if (acc >= half) return x.value
  }
  return sorted[sorted.length - 1]!.value
}

function computeFromComps(
  comps: ComparableProperty[],
  subject: CmaDetails,
  coords: { lat: number; long: number },
  maxComps: number,
  search: CmaSearchMeta,
): CmaResult {
  // Score and filter
  const scored = sameSeniorComps(comps, subject.seniorCommunity)
    .map(c => ({ comp: c, score: similarityScore(c, subject, coords) }))
    .filter(x => x.score > 0.02)
    .sort((a, b) => b.score - a.score)
    .slice(0, 20) // top 20 for valuation weights

  if (scored.length === 0) {
    throw new Error('NO_COMPS')
  }

  const totalWeight = scored.reduce((s, x) => s + x.score, 0)
  const subjectPool = hasPrivatePool(subject.swimmingPool)

  let estimatedValue: number
  let pricePerSqft: number | undefined

  if (subject.sqft && subject.sqft > 0) {
    // Adjusted-price method (preferred when sqft known)
    const validPpsf = scored.filter(x => x.comp.sqft && x.comp.sqft > 0)

    if (validPpsf.length >= 3) {
      // Weighted median of the adjusted prices: one odd sale (teardown,
      // gut-renovated flip) can't drag the value (Andy's pick, 2026-12-16).
      const adjusted = adjustCompPrices(validPpsf.map((x) => x.comp), { ...subject, pool: subjectPool })
      estimatedValue = Math.round(
        weightedMedian(adjusted.map((value, i) => ({ value, weight: validPpsf[i]!.score }))),
      )
      pricePerSqft = Math.round(estimatedValue / subject.sqft)
    } else {
      // Fall back to weighted sold price
      estimatedValue = Math.round(
        scored.reduce((s, x) => s + x.comp.soldPrice * x.score, 0) / totalWeight
      )
    }
  } else {
    // No sqft — use weighted sold price directly
    estimatedValue = Math.round(
      scored.reduce((s, x) => s + x.comp.soldPrice * x.score, 0) / totalWeight
    )
  }

  // Confidence: based on comp count + average similarity
  const avgScore = totalWeight / scored.length
  const confidence = Math.min(
    95,
    Math.max(35, Math.round(40 + scored.length * 2.5 + avgScore * 20))
  )

  const { low, high, dispersionPct } = buildEstimateRange(
    estimatedValue,
    scored.map(({ comp, score }) => ({
      soldPrice: comp.soldPrice,
      sqft: comp.sqft,
      score,
    })),
    subject.sqft,
    confidence,
  )

  const comparables: CmaComparable[] = scored.slice(0, maxComps).map(({ comp, score }) => {
    const distanceMi =
      comp.lat !== undefined && comp.long !== undefined
        ? Math.round(haversine(coords.lat, coords.long, comp.lat, comp.long) * 100) / 100
        : undefined
    return {
      mlsNumber: comp.mlsNumber,
      address: comp.address || 'Address on file',
      soldPrice: comp.soldPrice,
      beds: comp.beds,
      baths: comp.baths,
      sqft: comp.sqft,
      yearBuilt: comp.yearBuilt,
      soldDate: comp.soldDate,
      distanceMi,
      photoUrl: comp.photoUrl,
      score: Math.round(score * 1000) / 1000,
      lat: comp.lat,
      long: comp.long,
    }
  })

  return {
    value: estimatedValue,
    low,
    high,
    confidence,
    dispersionPct,
    comparablesUsed: scored.length,
    pricePerSqft,
    comparables,
    lat: coords.lat,
    long: coords.long,
    search,
  }
}

function resolveOptions(
  options?: CmaSearchOptions,
): Required<Omit<CmaSearchOptions, 'publicRecordSanity'>> & {
  publicRecordSanity: boolean
} {
  return {
    radiusMiles: options?.radiusMiles ?? DEFAULT_RADIUS,
    soldMonths: options?.soldMonths ?? DEFAULT_SOLD_MONTHS,
    livingAreaPct: Math.min(options?.livingAreaPct ?? DEFAULT_LIVING_AREA_PCT, MAX_LIVING_AREA_PCT),
    minComps: options?.minComps ?? DEFAULT_MIN_COMPS,
    maxComps: options?.maxComps ?? DEFAULT_MAX_COMPS,
    autoWiden: options?.autoWiden !== false,
    publicRecordSanity: options?.publicRecordSanity === true,
  }
}

function ladderFrom(start: number, ladder: readonly number[]): number[] {
  const idx = ladder.findIndex((v) => v >= start - 1e-9)
  if (idx < 0) return [...ladder]
  // Include start even if not exactly on ladder
  const rest = ladder.slice(idx)
  if (rest[0] !== start) return [start, ...rest.filter((v) => v > start)]
  return [...rest]
}

// ─── Public API ───────────────────────────────────────────────────────────────

export async function runCma(input: CmaInput): Promise<CmaResult> {
  const opts = resolveOptions(input.options)

  // Resolve coordinates
  let coords: { lat: number; long: number } | null = null

  if (input.lat && input.long) {
    coords = { lat: input.lat, long: input.long }
  }

  if (!coords) {
    coords = await geocode(input.address)
  }

  if (!coords) {
    throw new Error('GEOCODE_FAILED')
  }

  const widened: string[] = []
  let radiusMiles = opts.radiusMiles
  let soldMonths = opts.soldMonths
  let livingAreaPct = opts.livingAreaPct
  let comps: ComparableProperty[] = []

  const radiusSteps = opts.autoWiden
    ? ladderFrom(opts.radiusMiles, RADIUS_LADDER)
    : [opts.radiusMiles]
  const soldSteps = opts.autoWiden
    ? ladderFrom(opts.soldMonths, SOLD_MONTHS_LADDER)
    : [opts.soldMonths]
  const livingSteps = opts.autoWiden
    ? ladderFrom(opts.livingAreaPct, LIVING_AREA_LADDER)
    : [opts.livingAreaPct]

  // 1) Widen radius at the starting sold/living bands. One search at the
  // widest radius, nearest sales first, then each ladder step is a distance
  // cut of it: the same comps as one search per step, in one round trip.
  const widest = radiusSteps.length > 1
    ? await fetchComparables(coords, input.details, {
        radiusMiles: radiusSteps[radiusSteps.length - 1]!,
        soldMonths,
        livingAreaPct,
        nearestFirst: true,
      })
    : null
  for (const r of radiusSteps) {
    comps = widest
      ? widest.filter((c) =>
          c.lat != null && c.long != null
            ? haversine(coords.lat, coords.long, c.lat, c.long) <= r
            : r === radiusSteps[radiusSteps.length - 1])
      : await fetchComparables(coords, input.details, {
          radiusMiles: r,
          soldMonths,
          livingAreaPct,
        })
    radiusMiles = r
    if (r !== opts.radiusMiles && !widened.includes(`radius:${r}`)) {
      widened.push(`radius:${r}`)
    }
    if (comps.length >= opts.minComps) break
  }

  // 2) Widen sold window at the last radius
  if (opts.autoWiden && comps.length < opts.minComps) {
    for (const m of soldSteps) {
      if (m === soldMonths) continue
      comps = await fetchComparables(coords, input.details, {
        radiusMiles,
        soldMonths: m,
        livingAreaPct,
      })
      soldMonths = m
      widened.push(`soldMonths:${m}`)
      if (comps.length >= opts.minComps) break
    }
  }

  // 3) Widen living-area band
  if (opts.autoWiden && comps.length < opts.minComps && input.details.sqft) {
    for (const pct of livingSteps) {
      if (Math.abs(pct - livingAreaPct) < 1e-9) continue
      comps = await fetchComparables(coords, input.details, {
        radiusMiles,
        soldMonths,
        livingAreaPct: pct,
      })
      livingAreaPct = pct
      widened.push(`livingAreaPct:${pct}`)
      if (comps.length >= opts.minComps) break
    }
  }

  if (comps.length === 0) {
    throw new Error('NO_COMPS')
  }

  // Drop "widened" notes that match the starting defaults (no actual widen)
  const cleanedWidened = widened.filter((w) => {
    if (w === `radius:${opts.radiusMiles}`) return false
    if (w === `soldMonths:${opts.soldMonths}`) return false
    if (w === `livingAreaPct:${opts.livingAreaPct}`) return false
    return true
  })

  const search: CmaSearchMeta = {
    radiusMiles,
    soldMonths,
    livingAreaPct,
    widened: cleanedWidened,
    minComps: opts.minComps,
    maxComps: opts.maxComps,
  }

  const result = computeFromComps(comps, input.details, coords, opts.maxComps, search)
  if (!opts.publicRecordSanity) return result

  const {
    extractBuildingFacts,
    lookupPublicRecordByPoint,
    publicRecordSanityFlags,
  } = await import('./publicRecord.js')

  const annotated = await Promise.all(
    result.comparables.map(async (comp) => {
      if (
        !Number.isFinite(comp.lat) ||
        !Number.isFinite(comp.long) ||
        comp.lat == null ||
        comp.long == null
      ) {
        return comp
      }
      try {
        const locations = await lookupPublicRecordByPoint(comp.lat, comp.long, {
          includeOwner: false,
        })
        const facts = extractBuildingFacts(locations[0])
        const flags = publicRecordSanityFlags({
          mlsSqft: comp.sqft,
          mlsYearBuilt: comp.yearBuilt,
          recordSqft: facts.sqft,
          recordYearBuilt: facts.yearBuilt,
        })
        return {
          ...comp,
          publicRecordSanity: {
            recordSqft: facts.sqft,
            recordYearBuilt: facts.yearBuilt,
            ...flags,
          },
        }
      } catch {
        return comp
      }
    }),
  )

  return { ...result, comparables: annotated }
}
