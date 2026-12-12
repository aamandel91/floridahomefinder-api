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
import { AreaModel } from '../models/Area.js';
import { tenant } from '../config/tenant.config.js';
const SCOPE_TTL_MS = 60 * 60 * 1000; // 1 hour
let _cache = null;
let _refreshPromise = null;
async function fetchScope() {
    const areas = await AreaModel.find({ status: 'published' }, { 'repliersFilters.neighborhood': 1, 'repliersFilters.city': 1 }).lean();
    const neighborhoods = new Set();
    const cities = new Set();
    for (const area of areas) {
        const filters = area.repliersFilters;
        if (filters?.neighborhood?.length) {
            for (const n of filters.neighborhood) {
                if (n)
                    neighborhoods.add(n);
            }
        }
        if (filters?.city?.length) {
            for (const c of filters.city) {
                if (c)
                    cities.add(c);
            }
        }
    }
    const result = {
        neighborhoods: [...neighborhoods],
        cities: [...cities],
        loadedAt: Date.now()
    };
    console.log('[clubCommunityScope] loaded scope', JSON.stringify({ neighborhoods: result.neighborhoods.length, cities: result.cities.length, areas: areas.length }));
    return result;
}
/**
 * Returns the current list of allowed Repliers neighborhood names for the
 * club-communities-only tenant.  Returns `[]` for non-club tenants.
 *
 * The result is read from in-memory cache.  A background refresh is triggered
 * when the cache is stale.
 */
export async function getClubNeighborhoods() {
    if (tenant.siteScope.listingFilter !== 'club-communities-only')
        return [];
    const now = Date.now();
    // Cache warm and fresh — return immediately.
    if (_cache && now - _cache.loadedAt < SCOPE_TTL_MS) {
        return _cache.neighborhoods;
    }
    // Cache stale or cold — start a refresh (deduplicated).
    if (!_refreshPromise) {
        _refreshPromise = fetchScope()
            .then((scope) => {
            _cache = scope;
            return scope;
        })
            .catch((err) => {
            console.error('[clubCommunityScope] Failed to load scope from DB', err);
            // Keep stale cache on error rather than crashing
            return _cache ?? { neighborhoods: [], cities: [], loadedAt: 0 };
        })
            .finally(() => {
            _refreshPromise = null;
        });
    }
    // If we have a stale cache, return it immediately and let refresh happen
    // in the background (avoids blocking every request on a DB round-trip after
    // the TTL expires).
    if (_cache)
        return _cache.neighborhoods;
    // First-ever load — wait for the DB result.
    const scope = await _refreshPromise;
    return scope.neighborhoods;
}
/**
 * Returns the current list of allowed city names (from `repliersFilters.city[]`
 * on published Area documents) for the club-communities-only tenant.
 * Returns `[]` for non-club tenants.
 *
 * Used to filter the `/cities` and `/cities/by-county` endpoints so only
 * club-community cities appear in navigation/sitemap.
 */
export async function getClubCities() {
    if (tenant.siteScope.listingFilter !== 'club-communities-only')
        return [];
    const now = Date.now();
    if (_cache && now - _cache.loadedAt < SCOPE_TTL_MS) {
        return _cache.cities;
    }
    if (!_refreshPromise) {
        _refreshPromise = fetchScope()
            .then((scope) => {
            _cache = scope;
            return scope;
        })
            .catch((err) => {
            console.error('[clubCommunityScope] Failed to load scope from DB', err);
            return _cache ?? { neighborhoods: [], cities: [], loadedAt: 0 };
        })
            .finally(() => {
            _refreshPromise = null;
        });
    }
    if (_cache)
        return _cache.cities;
    const scope = await _refreshPromise;
    return scope.cities;
}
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
export async function applyClubCommunityScope(params) {
    const allowed = await getClubNeighborhoods();
    if (allowed.length === 0) {
        console.warn('[clubCommunityScope] No published Areas with neighborhood filters found; ' +
            'inventory scope is NOT enforced. Publish Areas with repliersFilters.neighborhood to activate.');
        return;
    }
    const requested = Array.isArray(params.neighborhood)
        ? params.neighborhood
        : [];
    if (requested.length > 0) {
        const intersection = requested.filter((n) => allowed.includes(n));
        // Preserve the caller's narrowing; force zero results when zero club
        // neighborhoods overlap (rather than leaking the full unscoped result).
        params.neighborhood = intersection.length > 0 ? intersection : ['__scope_empty__'];
    }
    else {
        params.neighborhood = allowed;
    }
}
/**
 * Force-refreshes the in-memory scope cache from the DB.  Used by cron jobs
 * that update Area documents so searches reflect the change without waiting
 * for the TTL to expire.
 */
export async function invalidateClubScopeCache() {
    _cache = null;
    _refreshPromise = null;
    await getClubNeighborhoods();
}
//# sourceMappingURL=clubCommunityScope.js.map