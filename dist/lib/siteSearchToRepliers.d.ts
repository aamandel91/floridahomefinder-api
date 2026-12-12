/**
 * Translates a site-backend saved-search record into the parameter shape that
 * Repliers' POST /searches endpoint expects.
 *
 * The site system stores raw frontend filter state (camelCase keys that mirror
 * the search UI) plus an optional drawn-polygon set and map-viewport bounds.
 * Repliers needs a subset of those translated into its own field names and
 * value conventions so it can match webhook events against the search.
 */
import type { ISavedSearch } from '../models/SavedSearch.js';
import type { RplSearchesCreateDto } from '../services/repliers/searches.js';
import { RplClass } from '../types/repliers.js';
export type RepliersSearchParams = Omit<RplSearchesCreateDto, 'class' | 'map'> & {
    class: RplClass | RplClass[];
    map?: string;
};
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
export declare function siteSearchToRepliersParams(search: Pick<ISavedSearch, 'name' | 'filters' | 'polygons' | 'mapBounds' | 'alertFrequency'>, repliersClientId: number): RepliersSearchParams | null;
//# sourceMappingURL=siteSearchToRepliers.d.ts.map