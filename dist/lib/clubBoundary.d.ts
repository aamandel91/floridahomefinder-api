/**
 * Club boundary handling for club pages (issue: club pages showed city-wide data).
 *
 * A club's geographic scope is its boundary polygon — stored either as
 * `repliersFilters.map` (search-specific polygon) or as `Club.boundary`
 * (display/admin polygon). Both use [lng, lat] coordinates, but the nesting
 * varies in the wild:
 *   - [ring]                 single polygon, one outer ring
 *   - [ring, ring, ...]      list of outer rings (LiveBy MultiPolygon import
 *                            flattens each part to its outer ring)
 *   - [[ring], [ring]]       MultiPolygon-style list of polygons
 *
 * These helpers normalise all of those to a list of outer rings, test points
 * against them, and serialise them the way Repliers expects its `map`
 * parameter (a MultiPolygon: every ring wrapped in its own polygon — a bare
 * [ring, ring] array is parsed by Repliers as one polygon whose second ring
 * is a hole, which would silently exclude most of a multi-part club).
 */
export type LngLat = [number, number];
/** Extract the outer ring(s) from any of the boundary nestings described above. */
export declare function outerRings(boundary: unknown): LngLat[][];
/** Ray-casting point-in-polygon for a [lng, lat] point against a [lng, lat] ring. */
export declare function pointInRing(point: LngLat, ring: LngLat[]): boolean;
export declare function isInsideBoundary(point: LngLat, boundary: unknown): boolean;
/**
 * Serialise a boundary as the Repliers `map` parameter: a JSON string of a
 * MultiPolygon (`[[ring], [ring], ...]`), so every club part is an OR branch
 * rather than a hole in the first polygon. Returns undefined when there is
 * no usable ring.
 */
export declare function toRepliersMapParam(boundary: unknown): string | undefined;
/** The boundary that scopes a club's listings: repliersFilters.map, then Club.boundary. */
export declare function effectiveClubBoundary(club: {
    boundary?: unknown;
    repliersFilters?: {
        map?: unknown;
    } | null;
}): unknown;
/**
 * Post-filter fetched listings to the club boundary (and out of the exclude
 * boundary). Repliers' `map` parameter is the primary scope, but it is not
 * trusted on its own: any listing whose coordinates fall outside the club
 * boundary is dropped here, so a club page can never render a non-club home
 * (e.g. a city-wide listing that slipped through a city-only filter).
 *
 * Listings without usable coordinates are dropped when an include boundary
 * exists — they cannot be verified as inside the club. Without an include
 * boundary they are kept (existing exclude-only behaviour).
 */
export declare function filterListingsToClubBoundary<T>(listings: T[], opts: {
    boundary?: unknown;
    excludeBoundary?: unknown;
    /** MLS neighborhood names that sit inside a loose polygon but are not the club. */
    excludeNeighborhoods?: RegExp[];
    /** Zips the polygon reaches that are outside the club. */
    excludeZips?: string[];
}): {
    listings: T[];
    dropped: number;
};
export declare function resolveClubExcludeBoundary(club: {
    slug: string;
    excludeBoundary?: unknown;
}): [number, number][][] | undefined;
/** Admin / migration: current request-time cutout for a club slug. */
export declare function clubExcludePreset(slug: string): [number, number][][] | undefined;
//# sourceMappingURL=clubBoundary.d.ts.map