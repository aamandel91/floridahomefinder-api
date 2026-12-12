/**
 * Club-community inventory scope — implements the `listingFilter:
 * 'club-communities-only'` half of T31 tenant scoping.
 *
 * When the active tenant has `siteScope.listingFilter === 'club-communities-only'`
 * every Repliers listing query MUST be intersected with this scope so that zero
 * non-club listings ever appear on the deployed club tenant.
 *
 * ## How the scope is derived
 * Published Area documents carry `repliersFilters.neighborhood[]` — the exact
 * Repliers neighborhood names that belong to each club cluster.  The union of
 * all those names is the allowed set.  Areas that have no neighborhood values
 * but do have `repliersFilters.city[]` contribute their cities as a coarser
 * fallback (a narrower gate than "all South FL" but broader than neighborhood).
 *
 * ## Caching
 * The DB query runs at most once per `SCOPE_TTL_MS` (default: 1 hour).  On a
 * cache miss the previous result is still returned while the refresh runs, so
 * callers never block on an in-progress DB fetch after the first load.
 *
 * ## Safety
 * If the Areas collection has no published documents (e.g. fresh environment)
 * the scope is empty and `applyClubCommunityScope` is a no-op with a warning.
 * This prevents a mis-configured deploy from producing a blank site.
 */
/**
 * Returns the current list of allowed Repliers neighborhood names for the
 * club-communities-only tenant.  Returns `[]` for non-club tenants.
 *
 * The result is read from in-memory cache.  A background refresh is triggered
 * when the cache is stale.
 */
export declare function getClubNeighborhoods(): Promise<string[]>;
/**
 * Returns the current list of allowed city names (from `repliersFilters.city[]`
 * on published Area documents) for the club-communities-only tenant.
 * Returns `[]` for non-club tenants.
 *
 * Used to filter the `/cities` and `/cities/by-county` endpoints so only
 * club-community cities appear in navigation/sitemap.
 */
export declare function getClubCities(): Promise<string[]>;
/**
 * Mutates `params` in-place to gate it to club-community neighborhoods.
 *
 * Rules:
 * - If `params.neighborhood` is already set, it is intersected with the
 *   allowed set.  An empty intersection means no club community was matched;
 *   the param is set to `['__scope_empty__']` so Repliers returns 0 results
 *   instead of leaking non-club listings.
 * - If `params.neighborhood` is unset, it is set to the full allowed set.
 * - If the allowed set is empty (no published Areas), the params are untouched
 *   and a warning is emitted.
 *
 * @param params  Any object with an optional `neighborhood?: string[]` field.
 */
export declare function applyClubCommunityScope(params: {
    neighborhood?: string[];
    [key: string]: unknown;
}): Promise<void>;
/**
 * Force-refreshes the in-memory scope cache from the DB.  Used by cron jobs
 * that update Area documents so searches reflect the change without waiting
 * for the TTL to expire.
 */
export declare function invalidateClubScopeCache(): Promise<void>;
//# sourceMappingURL=clubCommunityScope.d.ts.map