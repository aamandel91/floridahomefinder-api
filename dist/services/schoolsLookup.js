import config from '../config.js';
import _debug from 'debug';
const debug = _debug('repliers:services:schoolsLookup');
// ~0.005° grid (~550m). Listings on the same block share a cache entry.
const GRID = 200;
const TTL_MS = 24 * 60 * 60 * 1000;
const FAIL_TTL_MS = 5 * 60 * 1000;
const gridKey = (lat, lng) => `${Math.round(lat * GRID) / GRID},${Math.round(lng * GRID) / GRID}`;
const r4 = (n) => Math.round(n * 1e4) / 1e4;
const normalizeLevel = (raw) => {
    if (typeof raw !== 'string')
        return undefined;
    const s = raw.toLowerCase();
    if (s.includes('elem') || s.includes('primary'))
        return 'elementary';
    if (s.includes('middle') || s.includes('junior'))
        return 'middle';
    if (s.includes('high') || s.includes('secondary') || s.includes('senior'))
        return 'high';
    return undefined;
};
const toNum = (v) => {
    if (typeof v === 'number' && !Number.isNaN(v))
        return v;
    if (typeof v === 'string') {
        const n = Number(v);
        if (!Number.isNaN(n))
            return n;
    }
    return undefined;
};
/** Latest LiveBy rankStars (1–5). Ignores years without stars. */
const latestRankStars = (history) => {
    if (!Array.isArray(history) || !history.length)
        return undefined;
    const sorted = [...history].sort((a, b) => (b.year ?? 0) - (a.year ?? 0));
    for (const entry of sorted) {
        const stars = toNum(entry.rankStars);
        if (typeof stars === 'number')
            return stars;
    }
    return undefined;
};
/**
 * Search filters use the 1–10 scale (LiveBy rankStars × 2).
 * Stored school ratings stay on the 1–5 rankStars scale, so a filter score
 * is halved before it is compared.
 */
const scoreOutOfTenToStars = (score) => score / 2;
const starsWithinRatingBounds = (stars, minScore, maxScore) => {
    if (minScore > 0 && stars < scoreOutOfTenToStars(minScore))
        return false;
    if (maxScore > 0 && stars > scoreOutOfTenToStars(maxScore))
        return false;
    return true;
};
export default class SchoolsLookupService {
    static cache = new Map();
    // Regional school cache for polygon-based filtering
    static regionalSchools = [];
    static regionalCacheAge = 0;
    static REGIONAL_TTL_MS = 24 * 60 * 60 * 1000;
    static refreshingRegional = false;
    // Kept for call-site compatibility; LiveBy uses config.repliers directly.
    constructor(_repliers) { }
    static _resetCache() {
        SchoolsLookupService.cache.clear();
    }
    static _cacheSize() {
        return SchoolsLookupService.cache.size;
    }
    async fetchLiveByLocations(lat, lng, extra) {
        const params = new URLSearchParams({
            lat: String(r4(lat)),
            long: String(r4(lng)),
            type: 'school',
            source: 'LiveBy',
            resultsPerPage: '20',
            ...extra,
        });
        const url = `${config.repliers.base_url}/locations?${params}`;
        const res = await fetch(url, {
            headers: {
                'REPLIERS-API-KEY': config.repliers.api_key,
                'Content-Type': 'application/json',
            },
        });
        if (!res.ok) {
            debug('LiveBy locations failed %s → %d', params.toString(), res.status);
            return [];
        }
        const json = (await res.json());
        return Array.isArray(json.locations) ? json.locations : [];
    }
    parseLocations(raw) {
        return raw
            .map((loc) => {
            const school = loc.school;
            const name = loc.name || school?.schoolName || '';
            if (!name)
                return null;
            const level = normalizeLevel(school?.schoolLevel || school?.schoolType);
            const rating = latestRankStars(school?.metrics?.rankHistory);
            const assigned = !!(loc.isAssigned ?? school?.isAssigned);
            const entry = { name, assigned };
            if (level)
                entry.level = level;
            if (typeof rating === 'number')
                entry.rating = rating;
            return entry;
        })
            .filter((s) => !!s);
    }
    /**
     * Returns qualifying schools from the regional cache (may be empty on first
     * call until background warm finishes).
     */
    async getQualifyingCenters(minRating, level, maxRating = 0) {
        return SchoolsLookupService.regionalSchools
            .filter((s) => {
            if (!starsWithinRatingBounds(s.rating, minRating, maxRating))
                return false;
            if (level === 'any')
                return true;
            return s.level === level;
        })
            .map((s) => ({
            lat: s.lat,
            lng: s.lng,
            radiusKm: s.level === 'elementary' ? 2.5 : s.level === 'middle' ? 3.5 : 5.0,
        }));
    }
    /**
     * Kick off background population of the regional cache. Call on startup.
     * Non-blocking — searches fall back to windowed search until warm.
     */
    warmRegionalCache() {
        if (SchoolsLookupService.regionalSchools.length > 0 &&
            Date.now() - SchoolsLookupService.regionalCacheAge < SchoolsLookupService.REGIONAL_TTL_MS)
            return;
        if (SchoolsLookupService.refreshingRegional)
            return;
        SchoolsLookupService.refreshingRegional = true;
        this._populateRegionalCache()
            .catch((err) => debug('regionalCache warm failed: %O', err))
            .finally(() => { SchoolsLookupService.refreshingRegional = false; });
    }
    async _populateRegionalCache() {
        // Grid covering South Florida: lat 25.1–27.0, lng -81.0 to -80.0
        // 0.25° spacing gives ~27km × 22km cells; radius=30 (km) with resultsPerPage=50
        const gridPoints = [];
        for (let lat = 25.15; lat <= 27.0; lat += 0.25) {
            for (let lng = -80.95; lng <= -79.95; lng += 0.3) {
                gridPoints.push({
                    lat: Math.round(lat * 100) / 100,
                    lng: Math.round(lng * 100) / 100,
                });
            }
        }
        const seen = new Set();
        const result = [];
        // Process grid points in batches of 5 to avoid overwhelming the API
        for (let i = 0; i < gridPoints.length; i += 5) {
            const batch = gridPoints.slice(i, i + 5);
            await Promise.all(batch.map(async ({ lat, lng }) => {
                try {
                    const raw = await this.fetchLiveByLocations(lat, lng, {
                        radius: '30',
                        resultsPerPage: '50',
                    });
                    for (const loc of raw) {
                        const school = loc.school;
                        const name = loc.name || school?.schoolName || '';
                        if (!name)
                            continue;
                        const level = normalizeLevel(school?.schoolLevel || school?.schoolType);
                        if (!level)
                            continue;
                        const rating = latestRankStars(school?.metrics?.rankHistory);
                        if (typeof rating !== 'number')
                            continue;
                        const rawLat = toNum(loc.map?.latitude);
                        const rawLng = toNum(loc.map?.longitude);
                        if (rawLat === undefined || rawLng === undefined)
                            continue;
                        const key = `${name}|${rawLat}|${rawLng}`;
                        if (seen.has(key))
                            continue;
                        seen.add(key);
                        result.push({ name, level, rating, lat: rawLat, lng: rawLng });
                    }
                }
                catch { /* ignore individual failures */ }
            }));
        }
        SchoolsLookupService.regionalSchools = result;
        SchoolsLookupService.regionalCacheAge = Date.now();
        debug('regional school cache: %d schools', result.length);
    }
    async getSchoolsAt(lat, lng) {
        const key = gridKey(lat, lng);
        const now = Date.now();
        const hit = SchoolsLookupService.cache.get(key);
        if (hit && hit.expiresAt > now) {
            debug('cache hit %s', key);
            return hit.schools;
        }
        if (hit)
            SchoolsLookupService.cache.delete(key);
        try {
            // Prefer attendance-zone matches (wireframe: assigned schools only for zones).
            let raw = await this.fetchLiveByLocations(lat, lng, {
                pointWithinBoundary: 'true',
            });
            if (!raw.length) {
                raw = await this.fetchLiveByLocations(lat, lng, { radius: '8' });
            }
            const schools = this.parseLocations(raw);
            SchoolsLookupService.cache.set(key, {
                schools,
                expiresAt: now + TTL_MS,
            });
            debug('cache miss %s → %d schools', key, schools.length);
            return schools;
        }
        catch (err) {
            debug('LiveBy lookup failed for %s: %O', key, err);
            SchoolsLookupService.cache.set(key, {
                schools: [],
                expiresAt: now + FAIL_TTL_MS,
            });
            return [];
        }
    }
    async getBestSchoolsAt(lat, lng) {
        const schools = await this.getSchoolsAt(lat, lng);
        const best = {};
        // Prefer assigned (zoned) schools when both assigned + nearby exist.
        const ranked = [...schools].sort((a, b) => {
            const aA = a.assigned ? 1 : 0;
            const bA = b.assigned ? 1 : 0;
            if (aA !== bA)
                return bA - aA;
            return (b.rating ?? -Infinity) - (a.rating ?? -Infinity);
        });
        for (const s of ranked) {
            if (!s.level || typeof s.rating !== 'number')
                continue;
            if (!best[s.level])
                best[s.level] = s;
        }
        return best;
    }
    async passesSchoolFilter(lat, lng, opts) {
        const allBest = await this.getBestSchoolsAt(lat, lng);
        const minScore = opts.rating > 0 ? opts.rating : 0;
        const maxScore = opts.maxRating && opts.maxRating > 0 ? opts.maxRating : 0;
        let candidate;
        if (opts.level === 'any') {
            for (const lvl of ['elementary', 'middle', 'high']) {
                const s = allBest[lvl];
                if (s && typeof s.rating === 'number') {
                    if (!candidate || (candidate.rating ?? -Infinity) < s.rating) {
                        candidate = s;
                    }
                }
            }
        }
        else {
            candidate = allBest[opts.level];
        }
        const passes = !!candidate &&
            typeof candidate.rating === 'number' &&
            starsWithinRatingBounds(candidate.rating, minScore, maxScore);
        const result = { passes, allBest };
        if (candidate)
            result.bestSchool = candidate;
        if (candidate && typeof candidate.rating === 'number') {
            result.bestRating = candidate.rating;
        }
        return result;
    }
}
//# sourceMappingURL=schoolsLookup.js.map