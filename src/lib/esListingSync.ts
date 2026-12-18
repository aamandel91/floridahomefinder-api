/**
 * Shared pieces of the Repliers -> Elasticsearch listing copy, used by the
 * /cron/listings-sync runs and the Repliers listing webhooks.
 */
import type { RplListingsSingle } from '../services/repliers/listings.js'
import type { SearchAreaBounds } from '../types/searchArea.js'
import { ES_FILTER_RAW_FIELDS, ES_STORED_RAW_FIELDS } from '../services/elasticsearch/listingSearchPlan.js'
import { CONDITION_FIELDS } from '../services/listingCondition.js'

/**
 * Convert a SearchAreaBounds bounding box into the Repliers `map=` GeoJSON
 * polygon string — a single closed ring of [lng, lat] pairs.
 */
export function boundsToMapParam(bounds: SearchAreaBounds): string {
  const { minLng, maxLng, minLat, maxLat } = bounds
  return JSON.stringify([[
    [maxLng, maxLat],
    [minLng, maxLat],
    [minLng, minLat],
    [maxLng, minLat],
    [maxLng, maxLat],
  ]])
}

/**
 * Standard ray-casting point-in-polygon check for a single polygon ring.
 * Coords are [lng, lat] pairs (same convention as GeoJSON / Repliers).
 */
function isPointInPolygon(lng: number, lat: number, ring: [number, number][]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]
    const [xj, yj] = ring[j]
    const intersect =
      yi > lat !== yj > lat &&
      lng < ((xj - xi) * (lat - yi)) / (yj - yi || Number.MIN_VALUE) + xi
    if (intersect) inside = !inside
  }
  return inside
}

/**
 * Return true if the listing falls inside any ring of the excludePolygon.
 * Listings without coordinates are kept (conservative — don't drop unknowns).
 */
export function isListingExcluded(
  listing: RplListingsSingle,
  excludePolygon: [number, number][][] | null | undefined,
): boolean {
  if (!excludePolygon?.length) return false
  const map = listing.map as Record<string, unknown> | undefined
  const lat = parseFloat(String(map?.['latitude'] ?? ''))
  const lng = parseFloat(String(map?.['longitude'] ?? ''))
  if (isNaN(lat) || isNaN(lng)) return false
  return excludePolygon.some((ring) => isPointInPolygon(lng, lat, ring as [number, number][]))
}

/**
 * The jobs key shares its Repliers rate limit with every other background
 * call, so a long walk will meet a 429 now and then. Wait it out and ask
 * again (paced, at most 5 times) instead of dropping the rest of the range.
 */
export async function after429<T>(call: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await call()
    } catch (err: unknown) {
      const status = (err as { status?: number } | null)?.status
      if (status !== 429 || attempt >= 5) throw err
      await new Promise((r) => setTimeout(r, 10_000 * (attempt + 1)))
    }
  }
}

/**
 * Fields copied into ES: map pins, results cards (open house, price drop,
 * estimate, agents) and the seller display flags the scrubber reads.
 * The list is ~600 characters; Repliers accepted it (checked 2026-12-16).
 */
export const ES_SYNC_FIELDS = [...new Set([
  'mlsNumber', 'status', 'lastStatus', 'standardStatus', 'listDate',
  'soldPrice', 'listPrice', 'daysOnMarket', 'type', 'class',
  'address', 'details', 'images', 'history', 'office', 'timestamps',
  'boardId', 'map', 'permissions', 'originalPrice', 'listPriceLog',
  'openHouse', 'estimate', 'lot', 'agents', 'updatedOn', 'imagesScore',
  'photoCount', 'duplicates',
  ...ES_STORED_RAW_FIELDS.map((key) => `raw.${key}`),
  ...ES_FILTER_RAW_FIELDS.map((key) => `raw.${key}`),
  'raw.AssociationFee', 'raw.AssociationFeeFrequency',
  CONDITION_FIELDS,
])].join(',')
