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
];
function hasFilterValue(value) {
    if (value == null || value === '' || value === false)
        return false;
    if (Array.isArray(value) && value.length === 0)
        return false;
    return true;
}
/**
 * Returns the first unsupported filter key present on the request body,
 * or null when the ES pin path can safely handle the query.
 */
export function mapPinUnsupportedReason(body) {
    for (const key of MAP_PIN_UNSUPPORTED_KEYS) {
        if (hasFilterValue(body[key]))
            return key;
    }
    // Any raw.* — pin index does not store the MLS raw payload.
    for (const key of Object.keys(body)) {
        if (key.startsWith('raw.') && hasFilterValue(body[key]))
            return key;
    }
    return null;
}
//# sourceMappingURL=mapPinUnsupportedFilters.js.map