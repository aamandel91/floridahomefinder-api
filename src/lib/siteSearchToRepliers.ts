/**
 * Translates a site-backend saved-search record into the parameter shape that
 * Repliers' POST /searches endpoint expects.
 *
 * The site system stores raw frontend filter state (camelCase keys that mirror
 * the search UI) plus an optional drawn-polygon set and map-viewport bounds.
 * Repliers needs a subset of those translated into its own field names and
 * value conventions so it can match webhook events against the search.
 */

import type { ISavedSearch, IPolygonZone, IMapBounds } from '../models/SavedSearch.js'
import type { RplSearchesCreateDto } from '../services/repliers/searches.js'
import { RplClass, RplType } from '../types/repliers.js'

// ─── Defaults ──────────────────────────────────────────────────────────────

/**
 * Repliers requires minPrice / maxPrice on every saved-search write.
 * Use sentinel 0 / 0 to signal "no price constraint" — Repliers ignores
 * zeros as unbounded on both ends.
 */
const DEFAULT_MIN_PRICE = 0
const DEFAULT_MAX_PRICE = 0

// Notification-frequency vocabulary shared between the two systems.
const FREQ_MAP: Record<string, RplSearchesCreateDto['notificationFrequency']> = {
  instant: 'instant',
  daily: 'daily',
  weekly: 'weekly',
  monthly: 'monthly',
  none: undefined,
}

// ─── Type derivation ────────────────────────────────────────────────────────

function deriveType(filters: Record<string, unknown>): RplType {
  const status = filters['listingStatus'] as string | undefined
  return (status === 'rent' ? RplType.Lease : RplType.Sale)
}

// The Repliers API accepts an array of class values even though the TS DTO
// declares `class: RplClass` (single).  We match what the frontend sends.
function deriveClass(filters: Record<string, unknown>): RplClass[] {
  const lt = filters['listingType'] as string | undefined
  if (lt === 'condo') return [RplClass.condo]
  if (lt === 'allListings') return [RplClass.residential, RplClass.condo]
  if (lt === 'commercial' || lt === 'land' || lt === 'business') return [RplClass.commercial]
  return [RplClass.residential]
}

// ─── Map parameter builder ──────────────────────────────────────────────────

/**
 * Build the `map` value for the Repliers saved-search API from either drawn
 * include-zone polygons or a viewport bounding-box rectangle.
 *
 * Repliers expects an array of polygon rings (each ring is an array of
 * [lng, lat] pairs). The JSON-stringified form is what the API accepts.
 *
 * Returns undefined when neither polygons nor bounds are available so the
 * caller can omit the field entirely (Repliers then alerts globally).
 */
function buildMap(
  polygons: IPolygonZone[],
  mapBounds?: IMapBounds,
): string | undefined {
  const includeZones = polygons.filter((z) => z.type === 'include')

  if (includeZones.length > 0) {
    // Each zone's coords is already a ring of [lng, lat] pairs.
    return JSON.stringify(includeZones.map((z) => z.coords))
  }

  if (mapBounds) {
    const { ne, sw } = mapBounds
    const ring: number[][] = [
      [sw[0], ne[1]], // NW
      [ne[0], ne[1]], // NE
      [ne[0], sw[1]], // SE
      [sw[0], sw[1]], // SW
      [sw[0], ne[1]], // NW close
    ]
    return JSON.stringify([ring])
  }

  return undefined
}

// ─── Public API ────────────────────────────────────────────────────────────

// Looser type that allows class as an array (the DTO uses the enum singleton
// but the actual API — and frontend — sends arrays).
export type RepliersSearchParams = Omit<RplSearchesCreateDto, 'class' | 'map'> & {
  class: RplClass | RplClass[]
  map?: string
}

/**
 * Produce the Repliers saved-search creation params from a site `SavedSearch`
 * document and the user's Repliers clientId.
 *
 * Returns `null` when the alert frequency is 'none' — the caller should skip
 * creating the Repliers search entirely in that case.
 *
 * Native Repliers fields are mapped 1:1 where the schema allows. Everything
 * else (amenities, raw MLS flags, search tokens, locationId, polygons
 * exclusions, school rating, …) is stored on `customFilters` so the
 * frontend can re-apply the exact on-screen filter set (exclusion-polygon
 * pattern).
 */
export function siteSearchToRepliersParams(
  search: Pick<ISavedSearch, 'name' | 'filters' | 'polygons' | 'mapBounds' | 'alertFrequency'>,
  repliersClientId: number,
): RepliersSearchParams | null {
  const { name, filters, polygons, mapBounds, alertFrequency } = search

  const notificationFrequency = FREQ_MAP[alertFrequency ?? 'daily']
  if (alertFrequency === 'none') return null

  const map = buildMap(polygons ?? [], mapBounds)

  const minPrice = (filters['minPrice'] as number | undefined) ?? DEFAULT_MIN_PRICE
  const maxPrice = (filters['maxPrice'] as number | undefined) ?? DEFAULT_MAX_PRICE

  const params: RepliersSearchParams = {
    clientId: repliersClientId,
    name,
    type: deriveType(filters),
    class: deriveClass(filters),
    minPrice,
    maxPrice,
    ...(map ? { map } : {}),
    ...(notificationFrequency ? { notificationFrequency } : {}),
  }

  const minBeds = filters['minBeds'] as number | undefined
  const minBaths = filters['minBaths'] as number | undefined
  const minGarageSpaces = filters['minGarageSpaces'] as number | undefined
  const minParkingSpaces = filters['minParkingSpaces'] as number | undefined
  const schoolRating = filters['schoolRating'] as number | undefined
  const schoolRatingMax = filters['schoolRatingMax'] as number | undefined
  const maxMaintenanceFee = filters['maxMaintenanceFee'] as number | undefined
  const waterfront = filters['waterfront'] as string | undefined
  const styles = filters['style'] as string | string[] | undefined
  const cities = filters['city'] as string | string[] | undefined
  const neighborhoods = filters['neighborhood'] as string | string[] | undefined
  const propertyTypes = filters['propertyTypes'] as string[] | undefined

  if (minBeds) params.minBeds = minBeds
  if (minBaths) params.minBaths = Math.floor(minBaths)
  if (minGarageSpaces) params.minGarageSpaces = minGarageSpaces
  if (minParkingSpaces) params.minParkingSpaces = minParkingSpaces
  if (typeof maxMaintenanceFee === 'number') {
    ;(params as Record<string, unknown>)['maxMaintenanceFee'] = maxMaintenanceFee
  }
  if (waterfront === 'Y' || waterfront === 'N') {
    ;(params as Record<string, unknown>)['waterfront'] = waterfront
  }
  if (styles) {
    params.styles = Array.isArray(styles) ? styles : [styles]
  }
  if (cities) {
    params.cities = Array.isArray(cities) ? cities : [cities]
  }
  if (neighborhoods) {
    const list = Array.isArray(neighborhoods) ? neighborhoods : [neighborhoods]
    params.neighborhoods = list.join(',')
  }
  if (propertyTypes?.length) params.propertyTypes = propertyTypes

  if (
    (schoolRating && schoolRating > 0) ||
    (schoolRatingMax && schoolRatingMax > 0)
  ) {
    const schoolLevel = (filters['schoolLevel'] as string | undefined) || 'any'
    if (schoolRating && schoolRating > 0) {
      ;(params as Record<string, unknown>)['schoolRating'] = schoolRating
    }
    if (schoolRatingMax && schoolRatingMax > 0) {
      ;(params as Record<string, unknown>)['schoolRatingMax'] = schoolRatingMax
    }
    ;(params as Record<string, unknown>)['schoolLevel'] = schoolLevel
  }

  // Full filter blob for client-side re-apply (amenities, raw.*, search tokens,
  // locationId, open-house windows, exclude polygons, …).
  const excludeZones = (polygons ?? []).filter((z) => z.type === 'exclude')
  ;(params as Record<string, unknown>)['customFilters'] = {
    ...filters,
    ...(excludeZones.length
      ? { excludePolygons: excludeZones.map((z) => z.coords) }
      : {}),
  }

  return params
}
