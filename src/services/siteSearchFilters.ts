/**
 * Site saved search → the same Repliers search the site runs.
 *
 * A shopper's saved search stores the site's whole filter set (the web's
 * `Filters` object, sent as `customFilters`). Alert emails must match exactly
 * the homes that search shows on the site, so this mirrors the web's
 * `processParams` (floridahomefinder-web src/services/Search/adapter.ts) and
 * the `Search.request` split into an exact (union) search.
 *
 * Relative windows (days on market, sold within, price reduced, open houses)
 * are rebuilt from `now` on every run, so "last 7 days" stays the last 7 days.
 *
 * Locked by siteSearchFilters.parity.json: the web repo pins the same cases
 * against its own processParams (savedSearchParity.test.ts). Change both
 * together.
 */

import { EXCLUDED_PROPERTY_STYLES } from '../config/excludedPropertyStyles.js'
import type { ExactSearchRequest } from './exactSearch.js'

const STANDARD_ACTIVE = ['Active', 'Coming Soon']
const STANDARD_PUBLIC = ['Active', 'Coming Soon', 'Active Under Contract', 'Pending', 'Closed']
const FURNISHED_RAW = ['Furnished', 'Partially', 'Negotiable']
const MAIN_FLOOR_BEDROOM_RAW = ['not:0', 'not:null']
const NO_LEASE_RAW = [
  'contains:NoLease',
  'notContains:NoLease1stYearOwned',
  'notContains:NoLease2ndYearOwned',
]

/** Legacy listingType values → MLS styles (web configs/defaults/filter-types.ts). */
const LISTING_TYPE_STYLES: Record<string, string[]> = {
  residential: ['Single Family Residence'],
  condo: ['Condominium', 'Apartment', 'Stock Cooperative', 'Efficiency'],
  townhome: ['Townhouse'],
  villa: ['Villa'],
  semiDetached: ['Duplex', 'Triplex', 'Quadruplex'],
  multiFamily: ['Multi Family', 'Duplex', 'Triplex', 'Quadruplex'],
  land: ['Unimproved Land', 'Agriculture', 'Residential', 'Other'],
}

/** UI-only keys the site never sends to Repliers. */
const CLIENT_ONLY = [
  'openHouses',
  'priceReduced',
  'schoolRating',
  'schoolRatingMax',
  'schoolLevel',
  'standardStatusSelection',
  'includePending',
  'locationNames',
  'amenitiesOr',
  'schoolRadiusCenters',
  'searchOr',
  'searchOrGroups',
  'excludeZones',
  'clubSlug',
  'listingStatus',
  'listingType',
  'daysOnMarket',
  'soldWithin',
  'details.furnished',
  // Paging/sort belong to the caller.
  'pageNum',
  'resultsPerPage',
  'page',
  'pageSize',
  'sortBy',
  'listings',
  // Auto-search ("Homes picked for you") shorthand keys, mapped below.
  'pool',
  'senior55',
  'membership',
  'gated',
  'golf',
]

const list = (value: unknown): string[] =>
  value == null || value === ''
    ? []
    : (Array.isArray(value) ? value : [value]).map(String).filter(Boolean)

const positive = (value: unknown): number | undefined => {
  const n = Number(value)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

/** YYYY-MM-DD `amount` units before `now` (web Search/utils formatPastDate). */
export function pastDate(now: Date, amount: number, unit: 'day' | 'week' | 'month' | 'year'): string {
  const d = new Date(now.getTime())
  if (unit === 'day') d.setUTCDate(d.getUTCDate() - amount)
  if (unit === 'week') d.setUTCDate(d.getUTCDate() - amount * 7)
  if (unit === 'month') d.setUTCMonth(d.getUTCMonth() - amount)
  if (unit === 'year') d.setUTCFullYear(d.getUTCFullYear() - amount)
  return d.toISOString().slice(0, 10)
}

const WINDOWS: Record<string, [number, 'day' | 'week' | 'month' | 'year']> = {
  lastDay: [1, 'day'],
  lastWeek: [1, 'week'],
  last2Weeks: [2, 'week'],
  lastMonth: [1, 'month'],
  last3Months: [3, 'month'],
  last6Months: [6, 'month'],
  lastYear: [1, 'year'],
  last2Years: [2, 'year'],
}

export interface SiteSearch {
  /** Repliers listings params (both GET and POST keys). */
  filters: Record<string, unknown>
  /** Set when the site would run its exact (union) search instead. */
  exact?: Omit<ExactSearchRequest, 'filters' | 'page' | 'pageSize' | 'listings' | 'sortBy' | 'appState'>
}

export function siteFiltersToSearch(input: Record<string, unknown>, now = new Date()): SiteSearch {
  const f: Record<string, unknown> = Object.fromEntries(
    Object.entries(input || {}).filter(([, v]) => v !== undefined && v !== null),
  )
  const status = String(f['listingStatus'] || 'active')
  const out: Record<string, unknown> = { ...f }
  for (const key of CLIENT_ONLY) delete out[key]

  // listingStatus (web declarations.ts optionalTransformers.listingStatus)
  if (status === 'rent') {
    out['type'] = 'lease'
    out['standardStatus'] = STANDARD_ACTIVE
    out['propertyType'] = ['Residential Lease']
  } else if (status === 'sold') {
    out['type'] = 'sale'
    out['standardStatus'] = 'Closed'
  } else if (status === 'all') {
    out['type'] = 'sale'
    out['standardStatus'] = STANDARD_PUBLIC
  } else {
    out['type'] = 'sale'
    out['standardStatus'] = STANDARD_ACTIVE
    const picked = list(f['standardStatusSelection']).filter((s) => STANDARD_PUBLIC.includes(s))
    const isDefault =
      picked.length === STANDARD_ACTIVE.length && STANDARD_ACTIVE.every((s) => picked.includes(s))
    if (picked.length && !isDefault) out['standardStatus'] = [...new Set(picked)]
    else if (!picked.length && f['includePending']) {
      out['standardStatus'] = [...STANDARD_ACTIVE, 'Active Under Contract', 'Pending']
    }
  }

  // listingType: home types are styles; allListings is residential + condo class.
  const listingType = String(f['listingType'] || 'allListings')
  const styles = list(f['style'])
  if (listingType === 'allListings') out['class'] = ['residential', 'condo']
  else if (LISTING_TYPE_STYLES[listingType]) styles.push(...LISTING_TYPE_STYLES[listingType])
  const kept = [...new Set(styles)].filter(
    (s) => s.startsWith('not:') || !EXCLUDED_PROPERTY_STYLES.some((x) => x.toLowerCase() === s.toLowerCase()),
  )
  for (const x of EXCLUDED_PROPERTY_STYLES) if (!kept.includes(`not:${x}`)) kept.push(`not:${x}`)
  out['style'] = kept

  // Simple transformers (web declarations.ts simpleTransformers).
  if (f['minPrice'] != null) {
    const n = Number(f['minPrice'])
    if (Number.isFinite(n)) out['minPrice'] = n === 0 ? 1 : n
  }
  for (const key of ['maxPrice', 'minBaths', 'minGarageSpaces', 'minParkingSpaces', 'minYearBuilt', 'maxYearBuilt']) {
    const n = positive(f[key])
    if (n) out[key] = key === 'minBaths' ? Math.floor(n) : n
    else delete out[key]
  }
  if (f['minBeds'] != null) {
    const n = Number(f['minBeds'])
    if (n === -1) out['minBeds'] = 1
    else if (n > 0) out['minBeds'] = n
    else delete out['minBeds']
  }
  if (positive(out['minBeds']) && out['minBeds'] === out['maxBeds']) out['maxBedsPlus'] = 0

  // Relative windows, rebuilt from `now`.
  const dom = WINDOWS[String(f['daysOnMarket'])]
  if (dom) out['minListDate'] = pastDate(now, dom[0], dom[1])
  if (status === 'sold') {
    const sold = WINDOWS[String(f['soldWithin'])]
    out['minSoldDate'] = sold ? pastDate(now, sold[0], sold[1]) : (f['minSoldDate'] ?? pastDate(now, 2, 'year'))
  }
  if (f['priceReduced'] === true) {
    out['lastPriceChangeType'] = 'decrease'
    out['minPriceChangeDateTime'] = pastDate(now, 30, 'day')
  }
  if (f['openHouses'] === true || f['minOpenHouseDate']) {
    const today = now.toISOString().slice(0, 10)
    const min = String(f['minOpenHouseDate'] || today)
    const max = f['maxOpenHouseDate'] ? String(f['maxOpenHouseDate']) : undefined
    // A saved window that has passed rolls forward with the same length.
    if (max && max < today) {
      const days = Math.max(0, Math.round((Date.parse(max) - Date.parse(min)) / 86_400_000))
      out['minOpenHouseDate'] = today
      out['maxOpenHouseDate'] = new Date(Date.parse(today) + days * 86_400_000).toISOString().slice(0, 10)
    } else {
      out['minOpenHouseDate'] = min < today ? today : min
      if (max) out['maxOpenHouseDate'] = max
    }
  }

  // Furnished is For Rent only (web adapter.ts).
  if (status === 'rent' && (f['details.furnished'] || f['raw.Furnished'])) out['raw.Furnished'] = [...FURNISHED_RAW]
  else delete out['raw.Furnished']
  // Seasonal rentals are For Rent only too (web adapter.ts).
  if (status === 'rent' && String(f['seasonal']) === 'true') out['seasonal'] = 'true'
  else delete out['seasonal']

  // Auto-search shorthand keys (crmSavedSearchBatch, "Homes picked for you").
  if (f['pool'] === 'Y') out['raw.PoolPrivateYN'] = 'true'
  if (f['senior55'] === 'Y') out['raw.SeniorCommunityYN'] = 'true'
  if (f['senior55'] === 'N') out['raw.SeniorCommunityYN'] = 'false'
  if (f['membership'] === 'Y') out['raw.CustomProperty_MembershipRequiredYN'] = 'True'
  if (f['gated'] === 'Y') out['raw.CommunityFeatures'] = 'contains:Gated'
  if (f['golf'] === 'Y') out['amenities'] = [...new Set([...list(out['amenities']), 'Golf Course'])]

  // Legacy raw shapes (web filter-features.ts normalizeZeroResultRawFilters).
  if (list(out['raw.MainLevelBedrooms']).includes('gte:1')) out['raw.MainLevelBedrooms'] = [...MAIN_FLOOR_BEDROOM_RAW]
  if (out['waterfront'] === 'Y' || out['waterfront'] === 'N') {
    if (out['raw.WaterfrontYN'] == null || out['raw.WaterfrontYN'] === '') {
      out['raw.WaterfrontYN'] = out['waterfront'] === 'Y' ? 'true' : 'false'
    }
    delete out['waterfront']
  }
  const restrictionsField = 'raw.CustomProperty_Restrictions'
  const restrictions = list(out[restrictionsField])
  if (restrictions.some((v) => ['nolease', 'contains:nolease'].includes(v.toLowerCase()))) {
    const shapes = new Set(['nolease', ...NO_LEASE_RAW.map((v) => v.toLowerCase())])
    out[restrictionsField] = [...restrictions.filter((v) => !shapes.has(v.toLowerCase())), ...NO_LEASE_RAW]
    const operators = list(out['operator'])
    if (!operators.includes(`and:${restrictionsField}`)) operators.push(`and:${restrictionsField}`)
    out['operator'] = operators.length === 1 ? operators[0] : operators
  }
  // A single ZIP may be stored as a string; Repliers takes either.
  for (const key of Object.keys(out)) {
    const v = out[key]
    if (Array.isArray(v) && v.length === 0) delete out[key]
    if (v === '') delete out[key]
  }

  // Union filters the site runs through its exact search (web Search.request).
  const amenitiesOr = list(f['amenitiesOr'])
  const searchOr = Array.isArray(f['searchOr']) ? (f['searchOr'] as ExactSearchRequest['searchOr']) : []
  const searchOrGroups = Array.isArray(f['searchOrGroups'])
    ? (f['searchOrGroups'] as ExactSearchRequest['searchOrGroups'])
    : []
  const schoolRadiusCenters = Array.isArray(f['schoolRadiusCenters'])
    ? (f['schoolRadiusCenters'] as ExactSearchRequest['schoolRadiusCenters'])
    : []
  const excludeZones = Array.isArray(f['excludeZones'])
    ? (f['excludeZones'] as ExactSearchRequest['excludeZones'])
    : []
  const schoolRating = positive(f['schoolRating'])
  const schoolRatingMax = positive(f['schoolRatingMax'])
  const needsExact =
    amenitiesOr.length ||
    searchOr?.length ||
    searchOrGroups?.length ||
    schoolRadiusCenters?.length ||
    excludeZones?.length ||
    schoolRating ||
    schoolRatingMax
  if (!needsExact) return { filters: out }

  const amenitiesAnd = list(out['amenities'])
  delete out['amenities']
  return {
    filters: out,
    exact: {
      amenitiesAnd,
      amenitiesOr,
      searchOr,
      searchOrGroups,
      schoolRadiusCenters,
      excludeZones,
      schoolRating,
      schoolRatingMax,
      schoolLevel: (f['schoolLevel'] as ExactSearchRequest['schoolLevel']) || 'any',
    },
  }
}
