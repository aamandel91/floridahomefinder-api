import { normalizeCounty } from './floridaCounties.js';
/**
 * County names are stored with and without periods ("St. Lucie" vs "St Lucie").
 * Search-area settings and city records must still match.
 * Delegates to normalizeCounty (also strips "county" / Saint variants).
 */
export function normaliseCountyName(name) {
    return normalizeCounty(name);
}
/** True when `county` is one of the selected counties, ignoring punctuation. */
export function countyIsSelected(county, selected) {
    if (selected.length === 0)
        return true;
    const allowed = new Set(selected.map(normaliseCountyName));
    return allowed.has(normaliseCountyName(county));
}
//# sourceMappingURL=countyName.js.map