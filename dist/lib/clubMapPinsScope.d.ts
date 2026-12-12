import type { IClub } from '../models/Club.js';
type ClubScopeSource = Pick<IClub, 'slug' | 'boundary' | 'repliersFilters' | 'excludeBoundary'>;
/**
 * Post-filter map-pin rows to in-club inventory (polygon + corrections +
 * exclusions + dedupe). Count prefers the headline written by the club
 * listings route so search totals match the club page when the pin sample
 * is capped.
 */
export declare function scopeMapPinsToClub(club: ClubScopeSource, rows: Array<Record<string, unknown>>): {
    listings: Array<Record<string, unknown>>;
    count: number;
};
export {};
//# sourceMappingURL=clubMapPinsScope.d.ts.map