/**
 * Listing-scope corrections for published clubs whose stored filters are
 * incomplete. Applied at request time so a page does not wait on an admin edit.
 *
 * Neighborhood arrays are OR'd by Repliers. Names here are the raw MLS
 * spellings, merged with whatever the club already stores.
 *
 * A boundary still wins over these names in search (Repliers ANDs a polygon
 * with neighborhood, which drops parcels filed under a variant). The names
 * are the scope only when the club has no polygon — that is the PGA National
 * case, where city-only was returning all of Palm Beach Gardens.
 */
export declare function correctedNeighborhoods(slug: string, existing: string[] | null | undefined): string[] | undefined;
export declare function withCorrectedNeighborhoods<T extends {
    neighborhood?: string[] | null;
}>(slug: string, filters: T): T;
export declare function excludeNeighborhoodPatterns(slug: string): RegExp[];
export declare function excludeZips(slug: string): string[];
export declare function neighborhoodIsExcluded(slug: string, neighborhood: string | null | undefined): boolean;
//# sourceMappingURL=clubListingCorrections.d.ts.map