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
export declare const MAP_PIN_UNSUPPORTED_KEYS: readonly ["amenities", "amenitiesOr", "search", "searchOr", "searchOrGroups", "searchFields", "schoolRadiusCenters", "schoolRating", "schoolRatingMax", "imageSearchItems", "officeId", "operators", "waterfront", "swimmingPool"];
/**
 * Returns the first unsupported filter key present on the request body,
 * or null when the ES pin path can safely handle the query.
 */
export declare function mapPinUnsupportedReason(body: Record<string, unknown>): string | null;
//# sourceMappingURL=mapPinUnsupportedFilters.d.ts.map