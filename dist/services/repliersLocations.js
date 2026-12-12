import config from '../config.js';
import { AdminSettingModel } from '../models/AdminSetting.js';
import { SEARCH_AREA_KEY } from '../types/searchArea.js';
import { DEFAULT_SEARCH_AREA_BOUNDS } from '../lib/searchAreaBounds.js';
async function loadSearchAreaSettings() {
    try {
        if (config.app.disable_persistence) {
            return { bounds: DEFAULT_SEARCH_AREA_BOUNDS, selectedCounties: [], includePolygon: null };
        }
        const record = await AdminSettingModel.findOne({ key: SEARCH_AREA_KEY }).lean();
        const value = record?.value;
        return {
            bounds: value?.bounds ?? DEFAULT_SEARCH_AREA_BOUNDS,
            selectedCounties: Array.isArray(value?.selectedCounties) ? value.selectedCounties : [],
            includePolygon: value?.includePolygon ?? null,
        };
    }
    catch {
        return { bounds: DEFAULT_SEARCH_AREA_BOUNDS, selectedCounties: [], includePolygon: null };
    }
}
function boundsToMapParam(b) {
    return JSON.stringify([[
            [b.minLng, b.maxLat],
            [b.maxLng, b.maxLat],
            [b.maxLng, b.minLat],
            [b.minLng, b.minLat],
            [b.minLng, b.maxLat],
        ]]);
}
function closeRing(ring) {
    if (!ring.length)
        return ring;
    const [fx, fy] = ring[0];
    const [lx, ly] = ring[ring.length - 1];
    return fx === lx && fy === ly ? ring : [...ring, ring[0]];
}
const toTitleCase = (s) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).trim();
export class RepliersLocationsService {
    cache = null;
    cacheTtlMs = 24 * 60 * 60 * 1000;
    get repliersHeaders() {
        return {
            'REPLIERS-API-KEY': config.repliers.api_key,
            'Content-Type': 'application/json',
        };
    }
    /** Immediately evict the in-memory cache (call after search-area config changes). */
    clearCache() {
        this.cache = null;
    }
    /**
     * Build URLSearchParams containing only the geographic constraints for the
     * configured search area (counties + polygon, or bounds fallback).
     * Exposed so other routes can include the same constraints in their own requests.
     */
    async buildGeoParams() {
        const settings = await loadSearchAreaSettings();
        const params = new URLSearchParams();
        for (const county of settings.selectedCounties) {
            params.append('area', county);
        }
        if (settings.includePolygon?.length) {
            params.append('map', JSON.stringify([closeRing(settings.includePolygon[0])]));
        }
        else if (!settings.selectedCounties.length) {
            params.append('map', boundsToMapParam(settings.bounds));
        }
        return params;
    }
    /**
     * One Repliers aggregates request scoped to the configured search area.
     * Counties (area=) and polygon (map=) are applied together — Repliers ANDs them.
     * Falls back to a bounding-box map= only when neither is configured.
     */
    async fetchAggregates() {
        const now = Date.now();
        if (this.cache && this.cache.expiresAt > now) {
            return { cities: this.cache.cities, zips: this.cache.zips };
        }
        const params = await this.buildGeoParams();
        params.set('aggregates', 'address.city,address.zip');
        params.set('listings', 'false');
        params.set('status', 'A');
        const url = `${config.repliers.base_url}/listings?${params.toString()}`;
        const res = await fetch(url, { headers: this.repliersHeaders });
        if (!res.ok) {
            throw new Error(`Repliers aggregates request failed: ${res.status} ${res.statusText}`);
        }
        const json = await res.json();
        const addr = json.aggregates?.address ?? {};
        // Join city → county from the active South Florida market map when known.
        // Repliers city aggregates do not include county; never leave a fabricated label.
        const { activeCities } = await import('../config/activeMarkets.js');
        const cityCounty = new Map(activeCities.map((c) => [c.name.toLowerCase(), c.county]));
        const cities = Object.keys(addr.city ?? {})
            .filter(Boolean)
            .map(toTitleCase)
            .filter(Boolean)
            .sort()
            .map((name, idx) => ({
            id: idx + 1,
            name,
            county: cityCounty.get(name.toLowerCase()) ?? '',
        }));
        const zips = Object.keys(addr.zip ?? {})
            .map((z) => z.trim())
            .filter((z) => /^\d{5}$/.test(z))
            .sort()
            .map((zip, idx) => ({ id: idx + 1, zip, city: '', county: '' }));
        this.cache = { cities, zips, expiresAt: now + this.cacheTtlMs };
        return { cities, zips };
    }
    async getCities() {
        return (await this.fetchAggregates()).cities;
    }
    async getCitiesByIds(ids) {
        const set = new Set(ids);
        return (await this.getCities()).filter((c) => set.has(c.id));
    }
    /**
     * County names + active listing counts from Repliers, scoped to the given
     * board IDs. Used by the search-area admin page.
     */
    async getCounties(boardIds) {
        const results = await Promise.all(boardIds.map(async (id) => {
            const url = `${config.repliers.base_url}/listings?` +
                `aggregates=address.area&listings=false&status=A&boardId=${id}`;
            const res = await fetch(url, { headers: this.repliersHeaders });
            if (!res.ok)
                return {};
            const json = await res.json();
            return json.aggregates?.address?.area ?? {};
        }));
        const merged = new Map();
        for (const record of results) {
            for (const [name, count] of Object.entries(record)) {
                if (!name || typeof count !== 'number')
                    continue;
                merged.set(name, (merged.get(name) ?? 0) + count);
            }
        }
        const { toCanonicalFloridaCounty } = await import('../lib/floridaCounties.js');
        // Collapse St./Saint variants onto the canonical FL name; drop non-FL areas.
        const byCanonical = new Map();
        for (const [raw, count] of merged.entries()) {
            if (!raw || raw.startsWith('5') || raw === 'Other')
                continue;
            const canonical = toCanonicalFloridaCounty(raw);
            if (!canonical)
                continue;
            byCanonical.set(canonical, (byCanonical.get(canonical) ?? 0) + count);
        }
        return Array.from(byCanonical.entries())
            .map(([name, count]) => ({ name, count }))
            .sort((a, b) => b.count - a.count);
    }
    async getZipCodes() {
        return (await this.fetchAggregates()).zips;
    }
    async getZipCodesByIds(ids) {
        const set = new Set(ids);
        return (await this.getZipCodes()).filter((z) => set.has(z.id));
    }
    /**
     * One Repliers aggregates request for neighborhoods, scoped to the configured
     * search area (counties + polygon) and optionally a specific city.
     *
     * Junk MLS values (plat descriptions, parcels, rare entries) are filtered out.
     */
    async getNeighborhoods(cityFilter) {
        const settings = await loadSearchAreaSettings();
        const params = new URLSearchParams({
            aggregates: 'address.neighborhood',
            listings: 'false',
            status: 'A',
        });
        for (const county of settings.selectedCounties) {
            params.append('area', county);
        }
        if (settings.includePolygon?.length) {
            params.append('map', JSON.stringify([closeRing(settings.includePolygon[0])]));
        }
        else if (!settings.selectedCounties.length) {
            params.append('map', boundsToMapParam(settings.bounds));
        }
        if (cityFilter) {
            params.append('city', cityFilter);
        }
        const url = `${config.repliers.base_url}/listings?${params.toString()}`;
        const res = await fetch(url, { headers: this.repliersHeaders });
        if (!res.ok) {
            throw new Error(`Repliers neighborhoods request failed: ${res.status} ${res.statusText}`);
        }
        const json = await res.json();
        const aggs = json.aggregates?.address?.neighborhood ?? {};
        const toTitle = (s) => s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).trim();
        const JUNK_EXACT = new Set([
            'n/a', 'na', 'none', 'n a', 'residential', 'unincorporated', 'unknown', 'other', 'misc',
        ]);
        // Filters: starts with digit, contains MLS zone codes (semicolons), short Pb codes (Pb02),
        // and existing plat/tract/parcel/replat patterns.
        const JUNK_PATTERN = /^\d|[;]|^pb\d|\bpud\s+plat|\bpud\s+pl\s*\d|\btr\s+[a-z0-9]{1,3}$|\bpar\s+[a-z0-9]{1,3}$|\badd\s+\d+$|\bunrec\b|\bft\s+of\b|\breplat\b|\b(i{1,3}|iv|vi{0,3}|ix|x{1,3}|[a-z])\s+condo$/i;
        // Strip trailing Sec/Ph/Unit/Plat/Add/Tract qualifiers and lone numbers so that
        // "Boca Chase Sec 1" and "Boca Chase Sec 2" both collapse to "Boca Chase".
        const normalize = (s) => {
            let n = s;
            for (let i = 0; i < 4; i++) {
                const prev = n;
                n = n
                    .replace(/\s+(sec(tion)?|ph(ase)?|unit|plat|add(ition)?|tract|tr)\b.*/i, '')
                    .replace(/\s+no\.?\s*\d+$/i, '')
                    .replace(/\s+#\s*\S+$/, '')
                    .replace(/\s+\d+[a-f]?(-\d+[a-f]?)?$/i, '')
                    .replace(/\s*[&,/]+$/, '')
                    .trim();
                if (n === prev || n.length < 3)
                    break;
            }
            return n || s;
        };
        // Filter junk entries, preserve active counts.
        const filteredWithCounts = Object.entries(aggs)
            .filter(([raw]) => {
            const trimmed = raw.trim();
            if (!trimmed)
                return false;
            const lower = trimmed.toLowerCase();
            if (JUNK_EXACT.has(lower))
                return false;
            // Drop entries where the neighborhood is literally the city name
            if (cityFilter && lower === cityFilter.toLowerCase())
                return false;
            if (JUNK_PATTERN.test(trimmed))
                return false;
            return true;
        })
            .map(([raw, count]) => [raw.trim(), count])
            .sort(([a], [b]) => a.localeCompare(b));
        // Group by normalized key; keep the shortest (most general) canonical form per group
        // and sum the active counts of all members.
        const byNormalized = new Map();
        for (const [name, count] of filteredWithCounts) {
            const key = normalize(name).toLowerCase();
            const canonical = normalize(name);
            const existing = byNormalized.get(key);
            if (!existing) {
                byNormalized.set(key, { canonical, count });
            }
            else {
                // Prefer the shorter canonical; always sum the counts.
                byNormalized.set(key, {
                    canonical: canonical.length < existing.canonical.length ? canonical : existing.canonical,
                    count: existing.count + count,
                });
            }
        }
        // Drop any name that has a shorter sibling that is a strict word-boundary prefix of it.
        // e.g. if "Addison" is in the list, drop "Addison Estates", "Addison Pointe", etc.
        const sortedEntries = [...byNormalized.values()].sort((a, b) => a.canonical.localeCompare(b.canonical));
        const dedupedEntries = sortedEntries.filter((entry) => !sortedEntries.some((other) => other !== entry && entry.canonical.startsWith(other.canonical + ' ')));
        return dedupedEntries.map((entry, idx) => ({
            id: idx + 1,
            name: toTitle(entry.canonical),
            city: cityFilter ?? '',
            county: '',
            activeCount: entry.count,
        }));
    }
    async getNeighborhoodsByIds(ids, cityFilter) {
        const set = new Set(ids);
        return (await this.getNeighborhoods(cityFilter)).filter((n) => set.has(n.id));
    }
}
export default RepliersLocationsService;
//# sourceMappingURL=repliersLocations.js.map