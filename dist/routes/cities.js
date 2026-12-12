import { Router } from 'express';
import { MlsCityModel } from '../models/City.js';
import { CityMarketStatsModel } from '../models/CityMarketStats.js';
import { adminSettingsService } from '../services/instances.js';
import { getClubCities } from '../lib/clubCommunityScope.js';
const router = Router();
/**
 * GET /cities
 *
 * Returns all published cities, sorted by county and then orderIndex.
 * Used by the home page CitiesSection for SEO-optimised internal linking.
 *
 * Query params (all optional):
 *   county   – filter by county name
 *   featured – "true" to return featured only
 *   status   – "published" | "draft" (default: published)
 */
router.get('/', async (req, res, next) => {
    try {
        const filter = {
            status: req.query.status ?? 'published',
        };
        if (req.query.county) {
            filter.county = req.query.county;
        }
        if (req.query.featured === 'true') {
            filter.featured = true;
        }
        // ── Club-communities-only tenant scope ──────────────────────────────────
        // Restrict the city list to cities that appear in published Area documents
        // (`repliersFilters.city[]`) so the club tenant never surfaces non-club
        // cities in navigation, sitemap, or the homepage cities section.
        const clubCities = await getClubCities();
        if (clubCities.length > 0) {
            // Case-insensitive match: Repliers cities may differ in case from DB names.
            const normalise = (s) => s.toLowerCase().trim();
            const allowedSet = new Set(clubCities.map(normalise));
            filter['$expr'] = {
                $in: [{ $toLower: '$name' }, [...allowedSet]]
            };
        }
        const cities = await MlsCityModel.find(filter)
            .sort({ county: 1, orderIndex: 1, name: 1 })
            .lean();
        res.json({ cities, total: cities.length });
    }
    catch (err) {
        next(err);
    }
});
/**
 * GET /cities/by-county
 *
 * Returns published cities grouped by county, scoped to the configured search
 * area (selectedCounties + selectedCities from the admin Search Area settings).
 *
 * Scoping rules:
 *  - If selectedCounties is non-empty → include all published cities from those
 *    counties. County order follows the admin-configured order.
 *  - If selectedCities is non-empty → additionally include those specific cities
 *    even when their county is not in selectedCounties. They are grouped under
 *    their own county, appended after the selected-county groups.
 *  - If neither is configured → return all published cities (backward-compat).
 */
router.get('/by-county', async (_req, res, next) => {
    try {
        // Load search-area config to know which counties/cities are in scope.
        const searchArea = await adminSettingsService.getSearchAreaConfig();
        // Normalise a county/city name for fuzzy comparison:
        // strips periods and extra whitespace, lowercases.
        // "St. Lucie" == "St Lucie", "Miami-Dade" == "Miami-Dade"
        const normalise = (s) => s.replace(/\./g, '').trim().toLowerCase();
        const selectedCounties = searchArea.selectedCounties ?? [];
        const selectedCities = searchArea.selectedCities ?? [];
        const hasCountyFilter = selectedCounties.length > 0;
        const hasCityFilter = selectedCities.length > 0;
        // Pre-build normalised sets for fast lookup during in-memory filtering.
        const normCountySet = new Set(selectedCounties.map(normalise));
        const normCitySet = new Set(selectedCities.map(normalise));
        // Fetch all published cities then apply scope filter in-memory so that
        // normalised county name comparisons work across minor punctuation differences.
        const allCities = await MlsCityModel.find({ status: 'published' })
            .sort({ county: 1, orderIndex: 1, name: 1 })
            .lean();
        // ── Club-communities-only tenant scope ──────────────────────────────────
        // Additionally restrict to cities that belong to published Area documents.
        const clubCities = await getClubCities();
        const clubCitySet = clubCities.length > 0
            ? new Set(clubCities.map(normalise))
            : null; // null = no restriction (non-club tenant or no Areas published)
        const cities = (hasCountyFilter || hasCityFilter)
            ? allCities.filter((c) => {
                // Apply club-community gate first (fast short-circuit for non-club cities).
                if (clubCitySet && !clubCitySet.has(normalise(c.name)))
                    return false;
                if (hasCountyFilter && normCountySet.has(normalise(c.county)))
                    return true;
                if (hasCityFilter && normCitySet.has(normalise(c.name)))
                    return true;
                return false;
            })
            : clubCitySet
                ? allCities.filter((c) => clubCitySet.has(normalise(c.name)))
                : allCities;
        // Fetch median list prices from CityMarketStats in one query and merge.
        const slugs = cities.map((c) => c.slug);
        const marketStats = await CityMarketStatsModel.find({ citySlug: { $in: slugs } })
            .select('citySlug medListPrice')
            .lean();
        const medBySlug = new Map(marketStats.map((s) => [s.citySlug, s.medListPrice]));
        const citiesWithMed = cities.map((c) => ({
            ...c,
            medListPrice: medBySlug.get(c.slug) ?? undefined,
        }));
        const grouped = citiesWithMed.reduce((acc, city) => {
            if (!acc[city.county])
                acc[city.county] = [];
            acc[city.county].push(city);
            return acc;
        }, {});
        // Determine county ordering.
        // 1. selectedCounties (admin order) come first. Use the DB county name as the
        //    display key (e.g. "St. Lucie") matched via normalised comparison.
        // 2. Any extra counties that appear only because of selectedCities are appended, sorted.
        // 3. When nothing is configured fall back to the legacy hardcoded order.
        const dbCounties = Object.keys(grouped);
        let countyOrder;
        if (hasCountyFilter) {
            // Preserve admin selection order, resolved to actual DB county names.
            const ordered = [];
            const usedDbCounties = new Set();
            for (const selected of selectedCounties) {
                const dbMatch = dbCounties.find((c) => normalise(c) === normalise(selected));
                if (dbMatch && !usedDbCounties.has(dbMatch)) {
                    ordered.push(dbMatch);
                    usedDbCounties.add(dbMatch);
                }
            }
            // Append any extra counties that only appeared via selectedCities.
            const extras = dbCounties.filter((c) => !usedDbCounties.has(c)).sort();
            countyOrder = [...ordered, ...extras];
        }
        else if (hasCityFilter) {
            countyOrder = dbCounties.sort();
        }
        else {
            countyOrder = ['Miami-Dade', 'Broward', 'Palm Beach', 'Martin', 'St. Lucie'];
        }
        const result = countyOrder
            .filter((c) => grouped[c])
            .map((county) => ({ county, cities: grouped[county] }));
        res.json({ counties: result });
    }
    catch (err) {
        next(err);
    }
});
/**
 * GET /cities/neighborhood-index
 *
 * Returns a collision map of neighborhood names that appear in more than one
 * published city. Used by T28 community pages to render disambiguation crosslinks:
 *   "Looking for Boca West in Delray Beach?"
 *
 * Shape:
 *   { index: Record<string, Array<{ name: string; cityName: string; citySlug: string }>> }
 *
 * Key = lowercased neighborhood name. Only entries with 2+ cities are included.
 */
router.get('/neighborhood-index', async (_req, res, next) => {
    try {
        const cities = await MlsCityModel.find({ status: 'published' })
            .select('name slug neighborhoods')
            .lean();
        const map = new Map();
        for (const city of cities) {
            for (const hood of (city.neighborhoods ?? [])) {
                const key = hood.name.toLowerCase().trim();
                if (!key)
                    continue;
                if (!map.has(key))
                    map.set(key, []);
                map.get(key).push({ name: hood.name, cityName: city.name, citySlug: city.slug });
            }
        }
        const index = {};
        for (const [key, entries] of map) {
            if (entries.length > 1)
                index[key] = entries;
        }
        res.json({ index });
    }
    catch (err) {
        next(err);
    }
});
/** Newest timestamp among the dates the city page actually changed. */
function newestCityLastmod(...values) {
    let best = 0;
    for (const value of values) {
        if (!value)
            continue;
        const time = new Date(value).getTime();
        if (Number.isFinite(time) && time > best)
            best = time;
    }
    return best ? new Date(best).toISOString() : null;
}
/**
 * GET /cities/sitemap
 *
 * Lightweight batch endpoint for city and zip sitemap generation.
 * lastmod is the newest of pageDataUpdatedAt, listingCountUpdatedAt,
 * neighborhood/market stats timestamps, and updatedAt. pageDataUpdatedAt
 * alone freezes when the long page-data cron does not finish; a later
 * listing-count or stats sync still refreshes the city and zip pages.
 * zipCodes are the 5-digit zips stored by that sync, so the zip sitemap
 * does not need one Repliers aggregate call per city.
 *
 * Shape: { entries: Array<{ slug, lastmod, zipCodes }> }
 */
router.get('/sitemap', async (_req, res, next) => {
    try {
        const cities = await MlsCityModel.find({ status: 'published' })
            .select('slug pageDataUpdatedAt listingCountUpdatedAt updatedAt zipCodes neighborhoods.stats.statsUpdatedAt')
            .lean();
        const marketStats = await CityMarketStatsModel.find({
            citySlug: { $in: cities.map((c) => c.slug) },
        })
            .select('citySlug syncedAt updatedAt')
            .lean();
        const statsBySlug = new Map(marketStats.map((s) => [s.citySlug, s]));
        const entries = cities.map((c) => {
            const stats = statsBySlug.get(c.slug);
            const neighborhoodStats = (c.neighborhoods ?? []).map((hood) => hood.stats?.statsUpdatedAt);
            return {
                slug: c.slug,
                lastmod: newestCityLastmod(c.pageDataUpdatedAt, c.listingCountUpdatedAt, c.updatedAt, stats?.syncedAt, stats?.updatedAt, ...neighborhoodStats),
                zipCodes: (c.zipCodes ?? []).filter((zip) => /^\d{5}$/.test(zip)),
            };
        });
        res.set('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
        res.json({ entries });
    }
    catch (err) {
        next(err);
    }
});
/**
 * GET /cities/page-data/:slug
 * Used by the frontend city SEO page to avoid runtime Repliers API calls:
 * listing count, zip codes, neighborhoods, and per-subtype counts are all
 * stored here after the city-page-data-sync cron runs.
 *
 * Returns 404 if the city is unknown or not yet synced.
 * Returns the raw City document (all fields) when found.
 */
router.get('/page-data/:slug', async (req, res, next) => {
    try {
        const city = await MlsCityModel.findOne({
            slug: req.params.slug,
            status: 'published',
        }).lean();
        if (!city) {
            res.status(404).json({ error: 'City not found' });
            return;
        }
        res.json({ city });
    }
    catch (err) {
        next(err);
    }
});
export default router;
//# sourceMappingURL=cities.js.map