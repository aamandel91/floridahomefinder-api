import { EXCLUDED_PROPERTY_STYLES, isExcludedPropertyStyle, } from '../../config/excludedPropertyStyles.js';
import { RplLastStatus, RplStandardStatus, RplType } from '../../types/repliers.js';
import { parseRepliersMap } from '../../lib/polygonSearch.js';
const EXCLUDED_STYLE_MUST_NOT = {
    terms: { 'details.style.keyword': [...EXCLUDED_PROPERTY_STYLES] },
};
export const LISTINGS_INDEX = 'listings';
/** Statuses MLS Articles XX/XXI authorize for public sitemap / discovery. */
const PUBLIC_STANDARD_STATUSES = new Set([
    RplStandardStatus.Active,
    RplStandardStatus.ActiveUnderContract,
    RplStandardStatus.ComingSoon,
    RplStandardStatus.Pending,
    RplStandardStatus.Closed,
]);
const HIDDEN_STANDARD_STATUSES = new Set([
    RplStandardStatus.Expired,
    RplStandardStatus.Withdrawn,
    RplStandardStatus.Canceled,
    RplStandardStatus.Hold,
]);
const HIDDEN_LAST_STATUSES = new Set([
    RplLastStatus.Exp,
    RplLastStatus.Ter,
    RplLastStatus.Sus,
    RplLastStatus.Dft,
]);
function listingStandardStatus(listing) {
    const ss = listing['standardStatus'];
    return typeof ss === 'string' ? ss : undefined;
}
/** True when a listing must not appear in public discovery (sitemap / search index). */
export function isHiddenOffMarketListing(listing) {
    const ss = listingStandardStatus(listing);
    if (ss)
        return HIDDEN_STANDARD_STATUSES.has(ss);
    return HIDDEN_LAST_STATUSES.has(String(listing.lastStatus ?? ''));
}
/**
 * Derive the permanent address slug — mirrors generateStaticPropertyUrl in the frontend.
 * Format: {streetNumber}-[direction]-{streetName}-{streetSuffix}-[unitNumber]-{city}-{state}-{zip}
 *
 * streetDirectionPrefix (e.g. "SW" for "1500 SW 15th Street") is included
 * between the street number and name when present, matching the frontend logic.
 */
export function deriveSlug(listing) {
    const addr = listing.address;
    if (!addr)
        return null;
    // Prefer streetDirectionPrefix (pre-street), fall back to streetDirection.
    const direction = addr['streetDirectionPrefix'] || addr['streetDirection'] || '';
    const unitNumber = (addr['unitNumber'] || '')
        .trim()
        .replace(/^(?:#|apt|apartment|unit)\s*/i, '')
        .trim();
    const street = [
        addr['streetNumber'],
        direction || undefined,
        addr['streetName'],
        addr['streetSuffix'],
        unitNumber && unitNumber !== addr['streetNumber'] ? unitNumber : undefined
    ]
        .filter(Boolean)
        .join('-');
    const parts = [street, addr['city'], addr['state'], addr['zip']].filter(Boolean);
    if (parts.length < 3)
        return null;
    return parts
        .join('-')
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
}
export class ElasticsearchListingsService {
    client;
    constructor(client) {
        this.client = client;
    }
    // ── Circuit-breaker — avoids per-request error spam when the cluster is down ──
    _available = null; // null = not yet probed
    _lastProbeAt = 0;
    _probeIntervalMs = 5 * 60 * 1000; // re-probe every 5 min
    async isAvailable() {
        const now = Date.now();
        if (this._available !== null && now - this._lastProbeAt < this._probeIntervalMs) {
            return this._available;
        }
        try {
            await this.client.ping();
            if (this._available === false) {
                console.log('[elasticsearch] cluster connection restored — resuming ES operations');
            }
            this._available = true;
        }
        catch {
            if (this._available !== false) {
                console.warn('[elasticsearch] cluster unreachable — ES features disabled until connection is restored. Check ELASTICSEARCH_URL in .env');
            }
            this._available = false;
        }
        this._lastProbeAt = now;
        return this._available;
    }
    async ensureIndex() {
        if (!await this.isAvailable())
            return;
        const exists = await this.client.indices.exists({ index: LISTINGS_INDEX });
        if (exists)
            return;
        await this.client.indices.create({
            index: LISTINGS_INDEX,
            mappings: {
                properties: {
                    slug: { type: 'keyword' },
                    mlsNumber: { type: 'keyword' },
                    boardId: { type: 'integer' },
                    status: { type: 'keyword' },
                    lastStatus: { type: 'keyword' },
                    standardStatus: { type: 'keyword' },
                    displayPublic: { type: 'keyword' },
                    listDate: { type: 'date', format: 'yyyy-MM-dd||strict_date_optional_time' },
                    soldDate: { type: 'date', format: 'yyyy-MM-dd||strict_date_optional_time' },
                    listPrice: { type: 'float' },
                    soldPrice: { type: 'float' },
                    daysOnMarket: { type: 'integer' },
                    type: { type: 'keyword' },
                    /** Geo for map-viewport / draw-tool histogram + search filters. */
                    location: { type: 'geo_point' },
                    syncedAt: { type: 'date' },
                    class: { type: 'keyword' },
                    address: {
                        properties: {
                            streetNumber: { type: 'keyword' },
                            streetName: { type: 'text', fields: { keyword: { type: 'keyword' } } },
                            streetSuffix: { type: 'keyword' },
                            streetDirection: { type: 'keyword' },
                            streetDirectionPrefix: { type: 'keyword' },
                            unitNumber: { type: 'keyword' },
                            city: { type: 'text', fields: { keyword: { type: 'keyword' } } },
                            state: { type: 'keyword' },
                            zip: { type: 'keyword' },
                            area: { type: 'keyword' },
                            neighborhood: { type: 'keyword' }
                        }
                    },
                    details: {
                        properties: {
                            numBedrooms: { type: 'integer' },
                            numBedroomsPlus: { type: 'integer' },
                            numBathrooms: { type: 'float' },
                            numBathroomsHalf: { type: 'float' },
                            sqft: { type: 'keyword' },
                            yearBuilt: { type: 'keyword' },
                            description: { type: 'text' },
                            propertyType: { type: 'keyword' },
                            style: { type: 'text', fields: { keyword: { type: 'keyword' } } },
                            swimmingPool: { type: 'keyword' }
                        }
                    },
                    images: { type: 'keyword' },
                    history: { type: 'object', enabled: false },
                    office: { type: 'object', enabled: false },
                    timestamps: { type: 'object', enabled: false }
                }
            }
        });
    }
    async deleteListing(mlsNumber, boardId) {
        if (!await this.isAvailable())
            return;
        try {
            await this.client.delete({
                index: LISTINGS_INDEX,
                id: `${mlsNumber}-${boardId}`,
            });
        }
        catch (err) {
            // 404 = already gone — fine for idempotent cleanup of hidden statuses.
            if (err?.meta?.statusCode !== 404 && err?.statusCode !== 404) {
                throw err;
            }
        }
    }
    toDoc(listing, boardId, slug) {
        const lat = listing.map?.latitude != null ? parseFloat(String(listing.map.latitude)) : NaN;
        const lon = listing.map?.longitude != null ? parseFloat(String(listing.map.longitude)) : NaN;
        const location = Number.isFinite(lat) && Number.isFinite(lon) ? { lat, lon } : null;
        return {
            slug,
            mlsNumber: listing.mlsNumber,
            boardId,
            status: listing.status,
            lastStatus: listing.lastStatus,
            standardStatus: listingStandardStatus(listing) ?? null,
            displayPublic: listing.permissions?.displayPublic ?? null,
            listDate: listing.listDate || null,
            soldDate: listing.timestamps?.soldDate || null,
            listPrice: listing.listPrice ? parseFloat(String(listing.listPrice)) : null,
            soldPrice: listing.soldPrice ? parseFloat(String(listing.soldPrice)) : null,
            daysOnMarket: listing.daysOnMarket || null,
            type: listing.type,
            class: listing['class'] ?? null,
            location,
            address: listing.address,
            details: listing.details,
            images: Array.isArray(listing.images) ? listing.images.slice(0, 10) : [],
            history: listing.history || [],
            office: listing.office,
            timestamps: listing.timestamps,
            syncedAt: new Date().toISOString()
        };
    }
    /**
     * Ensure `location` geo_point exists on an already-created index
     * (ensureIndex is a no-op when the index already exists).
     */
    async ensureHistogramMappings() {
        if (!(await this.isAvailable()))
            return false;
        await this.ensureIndex();
        try {
            await this.client.indices.putMapping({
                index: LISTINGS_INDEX,
                properties: {
                    location: { type: 'geo_point' },
                    class: { type: 'keyword' },
                    details: {
                        properties: {
                            style: {
                                type: 'text',
                                fields: { keyword: { type: 'keyword' } },
                            },
                            swimmingPool: { type: 'keyword' },
                            numBedroomsPlus: { type: 'integer' },
                            numBathroomsHalf: { type: 'float' },
                        },
                    },
                    address: {
                        properties: {
                            unitNumber: { type: 'keyword' },
                            streetDirection: { type: 'keyword' },
                            streetDirectionPrefix: { type: 'keyword' },
                        },
                    },
                },
            });
        }
        catch (err) {
            // Already mapped / conflict — still usable if location exists.
            const msg = err instanceof Error ? err.message : String(err);
            if (!/already|exists|mapper/i.test(msg)) {
                console.warn('[elasticsearch] putMapping(location) failed:', msg);
            }
        }
        return true;
    }
    /**
     * Sparse map pins from the ES geo index — no Repliers round-trip.
     * Returns null when ES is down so callers can fall back.
     */
    async searchMapPins(filters, limit = 600, clubNeighborhoods = []) {
        if (!(await this.ensureHistogramMappings()))
            return null;
        const size = Math.max(1, Math.min(Math.floor(limit) || 600, 1000));
        // Stable seed for ~1 minute so identical pans reuse the same sample.
        const seed = Math.floor(Date.now() / 60_000);
        try {
            const result = await this.client.search({
                index: LISTINGS_INDEX,
                size,
                track_total_hits: true,
                query: {
                    function_score: {
                        query: this.buildHistogramQuery(filters, clubNeighborhoods),
                        functions: [
                            { random_score: { seed, field: 'mlsNumber' } },
                        ],
                        boost_mode: 'replace',
                    },
                },
                _source: [
                    'mlsNumber',
                    'boardId',
                    'status',
                    'lastStatus',
                    'standardStatus',
                    'listPrice',
                    'listDate',
                    'type',
                    'class',
                    'location',
                    'address',
                    'details',
                    'images',
                    'timestamps',
                ],
            });
            const total = typeof result.hits.total === 'number'
                ? result.hits.total
                : (result.hits.total?.value ?? 0);
            const listings = result.hits.hits
                .map((hit) => esDocToMapPin(hit._source))
                .filter((p) => p != null);
            return { listings, count: total };
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.warn('[elasticsearch] searchMapPins failed:', msg);
            return null;
        }
    }
    async upsertListing(listing, boardId) {
        if (!await this.isAvailable())
            return;
        const slug = deriveSlug(listing);
        if (!slug)
            return;
        // Expired / Canceled / Withdrawn / Hold must never stay in the public index.
        // Timeshare / Cabana / Co-Ownership are also removed from the site index.
        if (isHiddenOffMarketListing(listing) ||
            isExcludedPropertyStyle(listing.details?.style)) {
            await this.deleteListing(listing.mlsNumber, boardId);
            return;
        }
        await this.client.index({
            index: LISTINGS_INDEX,
            id: `${listing.mlsNumber}-${boardId}`,
            document: this.toDoc(listing, boardId, slug)
        });
    }
    async bulkUpsert(listings) {
        if (!await this.isAvailable())
            return { indexed: 0, skipped: listings.length };
        const ops = [];
        let skipped = 0;
        for (const listing of listings) {
            const slug = deriveSlug(listing);
            if (!slug) {
                skipped++;
                continue;
            }
            if (isHiddenOffMarketListing(listing) ||
                isExcludedPropertyStyle(listing.details?.style)) {
                ops.push({ delete: { _index: LISTINGS_INDEX, _id: `${listing.mlsNumber}-${listing.boardId}` } });
                skipped++;
                continue;
            }
            ops.push({ index: { _index: LISTINGS_INDEX, _id: `${listing.mlsNumber}-${listing.boardId}` } });
            ops.push(this.toDoc(listing, listing.boardId, slug));
        }
        if (ops.length === 0)
            return { indexed: 0, skipped };
        const result = await this.client.bulk({ operations: ops });
        const indexed = result.items.filter((item) => !item.index?.error && !item.delete?.error).length;
        return { indexed, skipped };
    }
    /**
     * Return a paginated list of all indexed slugs for sitemap generation.
     * Uses sort-based pagination for stable, efficient traversal.
     *
     * @param allowedNeighborhoods  When non-empty (club-communities-only tenant),
     *   only slugs whose `address.neighborhood` is in this set are returned.
     *   Listings with no neighborhood field are also included (conservative —
     *   avoids dropping valid club listings with sparse address data).
     */
    async getAllSlugs(page, limit, allowedNeighborhoods) {
        if (!await this.isAvailable())
            return { slugs: [], total: 0 };
        const from = (page - 1) * limit;
        // Build the must clause.  When allowedNeighborhoods is non-empty, gate to
        // club neighborhoods OR listings that have no neighborhood stored.
        const mustClauses = allowedNeighborhoods && allowedNeighborhoods.length > 0
            ? [
                { exists: { field: 'slug' } },
                {
                    bool: {
                        should: [
                            { bool: { must_not: { exists: { field: 'address.neighborhood' } } } },
                            { terms: { 'address.neighborhood': allowedNeighborhoods } },
                        ],
                        minimum_should_match: 1,
                    },
                },
            ]
            : [{ exists: { field: 'slug' } }];
        const result = await this.client.search({
            index: LISTINGS_INDEX,
            from,
            size: limit,
            _source: ['slug', 'syncedAt'],
            sort: [{ syncedAt: { order: 'desc' } }],
            // Exclude suppressed listings and MLS-forbidden off-market statuses
            // (Expired / Canceled / Withdrawn / Hold). Docs without standardStatus
            // fall back to lastStatus; docs missing both fields stay (pre-migration).
            query: {
                bool: {
                    must: mustClauses,
                    must_not: [
                        { term: { displayPublic: 'N' } },
                        { terms: { standardStatus: [...HIDDEN_STANDARD_STATUSES] } },
                        { terms: { lastStatus: [...HIDDEN_LAST_STATUSES] } },
                        EXCLUDED_STYLE_MUST_NOT,
                    ],
                    // Prefer publicly authorized statuses when standardStatus is present.
                    // Docs without the field (legacy) are kept unless lastStatus matched above.
                    should: [
                        { bool: { must_not: { exists: { field: 'standardStatus' } } } },
                        { terms: { standardStatus: [...PUBLIC_STANDARD_STATUSES] } },
                    ],
                    minimum_should_match: 1,
                },
            },
        });
        const total = typeof result.hits.total === 'number'
            ? result.hits.total
            : (result.hits.total?.value ?? 0);
        return {
            slugs: result.hits.hits.map((h) => {
                const src = h._source;
                return { slug: src['slug'] ?? '', syncedAt: src['syncedAt'] ?? '' };
            }),
            total,
        };
    }
    /**
     * SEO 2.3 — stable PIT + search_after walk of indexable active sale rows.
     */
    async forEachSitemapRow(onRow, allowedNeighborhoods) {
        if (!(await this.isAvailable())) {
            throw new Error('Elasticsearch unavailable');
        }
        const must = [
            // RplType.Sale = 'sale' but Repliers stores the type capitalized ('Sale').
            // Use terms to match both casing variants stored in the index.
            { terms: { type: [RplType.Sale, 'Sale'] } },
            // Include listings where standardStatus is explicitly Active/ComingSoon,
            // OR where standardStatus is absent (legacy listings that pre-date RESO).
            {
                bool: {
                    should: [
                        { bool: { must_not: { exists: { field: 'standardStatus' } } } },
                        { terms: { standardStatus: [RplStandardStatus.Active, RplStandardStatus.ComingSoon] } },
                    ],
                    minimum_should_match: 1,
                },
            },
        ];
        const must_not = [
            { term: { displayPublic: 'N' } },
            EXCLUDED_STYLE_MUST_NOT,
            // Exclude listings with known off-market standardStatus values.
            { terms: { standardStatus: [...HIDDEN_STANDARD_STATUSES] } },
        ];
        if (allowedNeighborhoods?.length) {
            must.push({
                bool: {
                    should: [
                        { bool: { must_not: { exists: { field: 'address.neighborhood' } } } },
                        { terms: { 'address.neighborhood': allowedNeighborhoods } },
                    ],
                    minimum_should_match: 1,
                },
            });
        }
        const pit = await this.client.openPointInTime({ index: LISTINGS_INDEX, keep_alive: '5m' });
        let searchAfter;
        try {
            for (;;) {
                const result = await this.client.search({
                    size: 500,
                    pit: { id: pit.id, keep_alive: '5m' },
                    sort: [{ mlsNumber: 'asc' }],
                    ...(searchAfter ? { search_after: searchAfter } : {}),
                    query: { bool: { must, must_not } },
                    _source: ['slug', 'syncedAt', 'images', 'address', 'mlsNumber'],
                });
                const hits = result.hits.hits;
                if (!hits.length)
                    break;
                for (const hit of hits) {
                    const src = (hit._source ?? {});
                    // Use stored slug when present; derive from address for legacy docs
                    // that were indexed before the slug field was added to the schema.
                    const storedSlug = String(src['slug'] ?? '').trim();
                    const slug = storedSlug || deriveSlug(src) || '';
                    if (!slug || !/-[a-z]{2}-\d{5}$/.test(slug))
                        continue;
                    const images = Array.isArray(src['images'])
                        ? src['images'].filter((u) => typeof u === 'string' && Boolean(u)).slice(0, 5)
                        : [];
                    const synced = src['syncedAt'];
                    const updatedOn = typeof synced === 'string' ? synced.slice(0, 10) : synced ? String(synced).slice(0, 10) : null;
                    onRow({ slug, updatedOn, images });
                }
                const last = hits[hits.length - 1];
                searchAfter = last?.sort;
                if (!searchAfter)
                    break;
            }
        }
        finally {
            await this.client.closePointInTime({ id: pit.id });
        }
    }
    /**
     * Find all listings indexed for a given address slug.
     * Returns them sorted by soldDate desc (most recent sold first), active first.
     */
    async findBySlug(slug) {
        if (!await this.isAvailable())
            return [];
        const result = await this.client.search({
            index: LISTINGS_INDEX,
            query: {
                bool: {
                    must: [{ term: { slug } }],
                    must_not: [
                        { terms: { standardStatus: [...HIDDEN_STANDARD_STATUSES] } },
                        { terms: { lastStatus: [...HIDDEN_LAST_STATUSES] } },
                        EXCLUDED_STYLE_MUST_NOT,
                    ],
                },
            },
            sort: [
                { status: { order: 'asc' } }, // 'A' before 'U'
                { soldDate: { order: 'desc', missing: '_last' } }
            ],
            size: 50
        });
        return result.hits.hits.map((hit) => hit._source);
    }
    /**
     * Server-side price histogram via ES `range` aggregation (`size: 0`).
     * Returns null when ES is unavailable or the query fails — callers fall back.
     */
    async priceHistogram(filters, ranges, clubNeighborhoods = []) {
        if (!(await this.ensureHistogramMappings()))
            return null;
        const esRanges = ranges.map((r, i) => {
            const keyed = {
                key: `b${i}`,
                from: r.min,
            };
            // ES `to` is exclusive; our inclusive max = nextStop-1 → use max+1.
            if (r.max != null)
                keyed.to = r.max + 1;
            return keyed;
        });
        try {
            const result = await this.client.search({
                index: LISTINGS_INDEX,
                size: 0,
                track_total_hits: true,
                query: this.buildHistogramQuery(filters, clubNeighborhoods),
                aggs: {
                    price_histogram: {
                        range: {
                            field: 'listPrice',
                            ranges: esRanges,
                        },
                    },
                },
            });
            const agg = result.aggregations?.['price_histogram'];
            const byKey = new Map((agg?.buckets ?? []).map((b) => [b.key, b.doc_count]));
            const total = typeof result.hits.total === 'number'
                ? result.hits.total
                : (result.hits.total?.value ?? 0);
            return {
                total,
                buckets: ranges.map((r, i) => ({
                    min: r.min,
                    max: r.max,
                    count: byKey.get(`b${i}`) ?? 0,
                })),
            };
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.warn('[elasticsearch] priceHistogram failed:', msg);
            return null;
        }
    }
    /** Translate Repliers-shaped histogram filters into an ES bool query. */
    buildHistogramQuery(filters, clubNeighborhoods) {
        const filterClauses = [{ exists: { field: 'listPrice' } }];
        const mustNot = [
            { term: { displayPublic: 'N' } },
            { terms: { standardStatus: [...HIDDEN_STANDARD_STATUSES] } },
            EXCLUDED_STYLE_MUST_NOT,
            // lastStatus is only authoritative when standardStatus is missing. A
            // listing can be standardStatus=Active with a stale lastStatus=Ter;
            // dropping it on lastStatus alone made the ES-backed search page
            // disagree with Repliers (which filters on standardStatus). Mirrors
            // isHiddenOffMarketListing().
            {
                bool: {
                    filter: [
                        { bool: { must_not: { exists: { field: 'standardStatus' } } } },
                        { terms: { lastStatus: [...HIDDEN_LAST_STATUSES] } },
                    ],
                },
            },
        ];
        const asStringList = (value) => {
            if (value == null || value === '')
                return [];
            if (Array.isArray(value))
                return value.map(String).filter(Boolean);
            return String(value)
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean);
        };
        const asNumber = (value) => {
            const n = typeof value === 'number' ? value : parseFloat(String(value ?? ''));
            return Number.isFinite(n) ? n : null;
        };
        const types = asStringList(filters['type']).map(normalizeListingType);
        if (types.length)
            filterClauses.push({ terms: { type: types } });
        const statuses = asStringList(filters['status']);
        if (statuses.length)
            filterClauses.push({ terms: { status: statuses } });
        const boardRaw = filters['boardId'];
        if (boardRaw != null) {
            const boards = (Array.isArray(boardRaw) ? boardRaw : [boardRaw])
                .map((b) => Number(b))
                .filter((n) => Number.isFinite(n));
            if (boards.length)
                filterClauses.push({ terms: { boardId: boards } });
        }
        const cities = asStringList(filters['city']);
        if (cities.length) {
            filterClauses.push({ terms: { 'address.city.keyword': cities } });
        }
        const neighborhoods = asStringList(filters['neighborhood']);
        if (neighborhoods.length) {
            filterClauses.push({ terms: { 'address.neighborhood': neighborhoods } });
        }
        else if (clubNeighborhoods.length) {
            filterClauses.push({
                terms: { 'address.neighborhood': clubNeighborhoods },
            });
        }
        const zips = asStringList(filters['zip']);
        if (zips.length)
            filterClauses.push({ terms: { 'address.zip': zips } });
        const areas = asStringList(filters['area']);
        if (areas.length)
            filterClauses.push({ terms: { 'address.area': areas } });
        const minPrice = asNumber(filters['minPrice']);
        if (minPrice != null) {
            filterClauses.push({ range: { listPrice: { gte: minPrice } } });
        }
        const maxPrice = asNumber(filters['maxPrice']);
        if (maxPrice != null) {
            filterClauses.push({ range: { listPrice: { lte: maxPrice } } });
        }
        const minBeds = asNumber(filters['minBeds']);
        if (minBeds != null) {
            filterClauses.push({
                range: { 'details.numBedrooms': { gte: minBeds } },
            });
        }
        const maxBeds = asNumber(filters['maxBeds']);
        if (maxBeds != null) {
            filterClauses.push({
                range: { 'details.numBedrooms': { lte: maxBeds } },
            });
        }
        const minBaths = asNumber(filters['minBaths']);
        if (minBaths != null && minBaths > 0) {
            // numBathrooms is full + half. Full baths are the difference.
            const full = Math.floor(minBaths);
            filterClauses.push({
                script: {
                    script: {
                        lang: 'painless',
                        source: "double total = doc['details.numBathrooms'].size() == 0 ? 0 : doc['details.numBathrooms'].value;" +
                            "double half = doc['details.numBathroomsHalf'].size() == 0 ? 0 : doc['details.numBathroomsHalf'].value;" +
                            'return (total - half) >= params.min;',
                        params: { min: full },
                    },
                },
            });
        }
        const propertyTypes = asStringList(filters['propertyType']);
        if (propertyTypes.length) {
            filterClauses.push({
                terms: { 'details.propertyType': propertyTypes },
            });
        }
        // Home-type chips (Villas, Condos, …) map to Repliers `style`, not propertyType.
        // Repliers uses `not:StyleName` for exclusions — the frontend always appends
        // those (Timeshare/Cabana/…). Treat `not:` as must_not; never terms-match them.
        const styles = asStringList(filters['style']);
        const styleInclude = styles.filter((s) => !s.toLowerCase().startsWith('not:'));
        const styleExclude = styles
            .filter((s) => s.toLowerCase().startsWith('not:'))
            .map((s) => s.slice(4).trim())
            .filter(Boolean);
        if (styleInclude.length) {
            filterClauses.push({
                terms: { 'details.style.keyword': styleInclude },
            });
        }
        if (styleExclude.length) {
            mustNot.push({
                terms: { 'details.style.keyword': styleExclude },
            });
        }
        // RESO standardStatus from the client (Active / Pending / …). Most legacy
        // docs have null standardStatus — keep those unless an explicit list is sent.
        const standardStatuses = asStringList(filters['standardStatus']);
        if (standardStatuses.length) {
            filterClauses.push({
                bool: {
                    should: [
                        { terms: { standardStatus: standardStatuses } },
                        { bool: { must_not: { exists: { field: 'standardStatus' } } } },
                    ],
                    minimum_should_match: 1,
                },
            });
        }
        const geo = this.geoFilterFromMap(filters['map']);
        if (geo)
            filterClauses.push(geo);
        return {
            bool: {
                filter: filterClauses,
                must_not: mustNot,
                should: [
                    { bool: { must_not: { exists: { field: 'standardStatus' } } } },
                    { terms: { standardStatus: [...PUBLIC_STANDARD_STATUSES] } },
                ],
                minimum_should_match: 1,
            },
        };
    }
    geoFilterFromMap(mapValue) {
        const rings = parseRepliersMap(mapValue);
        if (!rings.length)
            return null;
        const ringToPolygon = (ring) => ({
            geo_polygon: {
                location: {
                    points: ring.slice(0, -1).map(([lng, lat]) => ({
                        lat,
                        lon: lng,
                    })),
                },
            },
        });
        if (rings.length === 1) {
            const ring = rings[0];
            const bbox = ringBoundingBox(ring);
            // Viewport rectangles → cheaper bounding box; freehand stays polygon.
            if (bbox && isAxisAlignedRectangle(ring)) {
                return {
                    geo_bounding_box: {
                        location: {
                            top_left: { lat: bbox.maxLat, lon: bbox.minLng },
                            bottom_right: { lat: bbox.minLat, lon: bbox.maxLng },
                        },
                    },
                };
            }
            return ringToPolygon(ring);
        }
        return {
            bool: {
                should: rings.map(ringToPolygon),
                minimum_should_match: 1,
            },
        };
    }
}
function ringBoundingBox(ring) {
    let minLng = Infinity;
    let maxLng = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const [lng, lat] of ring) {
        if (lng < minLng)
            minLng = lng;
        if (lng > maxLng)
            maxLng = lng;
        if (lat < minLat)
            minLat = lat;
        if (lat > maxLat)
            maxLat = lat;
    }
    if (![minLng, maxLng, minLat, maxLat].every(Number.isFinite))
        return null;
    return { minLng, maxLng, minLat, maxLat };
}
/** True when the ring is (approx) a closed axis-aligned rectangle. */
function isAxisAlignedRectangle(ring) {
    const unique = ring.slice(0, -1);
    if (unique.length < 4 || unique.length > 5)
        return false;
    const lngs = new Set(unique.map(([lng]) => lng));
    const lats = new Set(unique.map(([, lat]) => lat));
    return lngs.size === 2 && lats.size === 2;
}
/**
 * Repliers search params often use lowercase `sale`/`lease`, but indexed
 * listing documents store capitalized `Sale`/`Lease` (keyword, case-sensitive).
 */
function normalizeListingType(value) {
    const key = value.trim().toLowerCase();
    if (key === 'sale')
        return 'Sale';
    if (key === 'lease' || key === 'rent')
        return 'Lease';
    return value;
}
/** Shape an ES listing doc into the sparse Property object the map expects. */
function esDocToMapPin(src) {
    if (!src?.['mlsNumber'])
        return null;
    const loc = src['location'];
    const lat = loc?.lat;
    const lon = loc?.lon;
    if (typeof lat !== 'number' || typeof lon !== 'number')
        return null;
    const details = src['details'] || {};
    const address = src['address'] || {};
    const timestamps = src['timestamps'] || {};
    const images = Array.isArray(src['images']) ? src['images'].slice(0, 1) : [];
    return {
        mlsNumber: src['mlsNumber'],
        boardId: src['boardId'],
        status: src['status'],
        lastStatus: src['lastStatus'],
        // Omit null/empty — most legacy docs store explicit null. Frontend
        // visibility treats null like missing (`!= null`), but omitting keeps
        // payloads aligned with Repliers (which never sends null).
        ...(typeof src['standardStatus'] === 'string' && src['standardStatus']
            ? { standardStatus: src['standardStatus'] }
            : {}),
        listPrice: src['listPrice'],
        listDate: src['listDate'],
        type: src['type'],
        class: src['class'],
        map: { latitude: lat, longitude: lon },
        address: {
            streetNumber: address['streetNumber'],
            streetName: address['streetName'],
            streetSuffix: address['streetSuffix'],
            streetDirection: address['streetDirection'],
            streetDirectionPrefix: address['streetDirectionPrefix'],
            unitNumber: address['unitNumber'],
            city: address['city'],
            state: address['state'],
            zip: address['zip'],
            area: address['area'],
            neighborhood: address['neighborhood'],
        },
        details: {
            propertyType: details['propertyType'],
            style: details['style'],
            swimmingPool: details['swimmingPool'],
            numBedrooms: details['numBedrooms'],
            numBedroomsPlus: details['numBedroomsPlus'],
            numBathrooms: details['numBathrooms'],
            numBathroomsHalf: details['numBathroomsHalf'],
            sqft: details['sqft'],
        },
        images,
        timestamps: {
            listingEntryDate: timestamps['listingEntryDate'],
            photosUpdated: timestamps['photosUpdated'],
            soldDate: timestamps['soldDate'],
        },
    };
}
//# sourceMappingURL=listings.js.map