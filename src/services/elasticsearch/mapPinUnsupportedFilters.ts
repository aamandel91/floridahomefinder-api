/**
 * Filters the ES map-pin index cannot answer. When present, /listings/map-pins
 * returns `{ fallback: true }` so the client uses the live Repliers sampler.
 *
 * The pin docs are a sparse geo projection — no MLS `raw.*` payload, no
 * keyword/description search, and no waterfront flag. Serving ES pins while
 * those filters are on returns the unfiltered city sample (e.g. Parkland
 * Waterfront Yes still shows ~200 pins instead of ~30).
 */

/** Named keys that are never applied by buildHistogramQuery / searchMapPins. */
export const MAP_PIN_UNSUPPORTED_KEYS = [
  'amenities',
  'amenitiesOr',
  'search',
  'searchOr',
  'searchOrGroups',
  'searchFields',
  'schoolRadiusCenters',
  'schoolRating',
  'schoolRatingMax',
  'imageSearchItems',
  'officeId',
  'operators',
  // Not stored on pin docs; Repliers rewrites waterfront=Y → raw.WaterfrontYN.
  'waterfront',
  'swimmingPool',
  // More Filters fields the pin docs do not filter on (pins ignored them and
  // showed homes the grid excluded). Raw `operator` is the Repliers name.
  'operator',
  'minSqft',
  'maxSqft',
  'minLotSizeSqft',
  'maxLotSizeSqft',
  'minYearBuilt',
  'maxYearBuilt',
  'minGarageSpaces',
  'minParkingSpaces',
  'maxMaintenanceFee',
  'minListDate',
  'maxListDate',
  'lastPriceChangeType',
  'minPriceChangeDateTime',
  'minOpenHouseDate',
  'maxOpenHouseDate',
  'minSoldDate',
  'maxSoldDate',
  // Repliers AI photo quality scores are not on pin docs.
  'overallQuality',
  'kitchenQuality',
  'bathroomQuality',
  'bedroomQuality',
  'livingRoomQuality',
  'diningRoomQuality',
  'frontOfStructureQuality',
  'minQuality',
  'maxQuality',
] as const

function hasFilterValue(value: unknown): boolean {
  if (value == null || value === '' || value === false) return false
  if (Array.isArray(value) && value.length === 0) return false
  return true
}

/**
 * Returns the first unsupported filter key present on the request body,
 * or null when the ES pin path can safely handle the query.
 */
export function mapPinUnsupportedReason(
  body: Record<string, unknown>
): string | null {
  for (const key of MAP_PIN_UNSUPPORTED_KEYS) {
    if (hasFilterValue(body[key])) return key
  }
  // Any raw.* — pin index does not store the MLS raw payload.
  for (const key of Object.keys(body)) {
    if (key.startsWith('raw.') && hasFilterValue(body[key])) return key
  }
  return null
}
