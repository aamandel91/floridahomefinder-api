import assert from 'node:assert/strict';
import test from 'node:test';
import { default as ExactSearchService, buildBundledQueries, intersectSets, requiresDescriptionAndAcrossGroups, resetExactSearchCache, sortExactListings, unionSets, } from './exactSearch.js';
test('unions disjoint and overlapping listing IDs exactly', () => {
    assert.deepEqual([...unionSets([new Set(['ocean-1', 'both']), new Set(['lake-1', 'both'])])].sort(), ['both', 'lake-1', 'ocean-1']);
});
test('intersects independent filter-category unions', () => {
    const views = unionSets([
        new Set(['ocean-pool', 'ocean-only']),
        new Set(['lake-pool', 'lake-only']),
    ]);
    const pools = new Set(['ocean-pool', 'lake-pool', 'pool-only']);
    assert.deepEqual([...intersectSets([views, pools])].sort(), [
        'lake-pool',
        'ocean-pool',
    ]);
});
test('sorts the exact deduplicated inventory with stable ID tie breaks', () => {
    const listings = [
        { mlsNumber: 'B', listPrice: '500000' },
        { mlsNumber: 'C', listPrice: '400000' },
        { mlsNumber: 'A', listPrice: '500000' },
    ];
    assert.deepEqual(sortExactListings(listings, 'listPriceDesc').map((item) => item.mlsNumber), ['A', 'B', 'C']);
});
test('bathsDesc sorts full first, then half, across the whole set (SR-57)', () => {
    const listings = [
        { mlsNumber: 'A', details: { numBathrooms: '8', numBathroomsHalf: '2' } },
        { mlsNumber: 'B', details: { numBathrooms: '7', numBathroomsHalf: '0' } },
        { mlsNumber: 'C', details: { numBathrooms: '9', numBathroomsHalf: '3' } },
    ];
    assert.deepEqual(sortExactListings(listings, 'bathsDesc').map((item) => item.mlsNumber), ['B', 'C', 'A']);
    assert.deepEqual(sortExactListings(listings, 'bathsAsc').map((item) => item.mlsNumber), ['A', 'C', 'B']);
});
test('returns one exact count and stable pages for Ocean OR Lake', async () => {
    resetExactSearchCache();
    const byToken = {
        Ocean: [
            { mlsNumber: 'O1', map: { latitude: '26.1', longitude: '-80.1' } },
            { mlsNumber: 'BOTH', map: { latitude: '26.2', longitude: '-80.2' } },
        ],
        Lake: [
            { mlsNumber: 'L1', map: { latitude: '26.3', longitude: '-80.3' } },
            { mlsNumber: 'BOTH', map: { latitude: '26.2', longitude: '-80.2' } },
        ],
    };
    const fakeSearch = async (params) => ({
        listings: byToken[String(params.search)] ?? [],
        count: (byToken[String(params.search)] ?? []).length,
        page: 1,
        pageSize: 200,
        numPages: 1,
    });
    const listingsService = {
        search: fakeSearch,
        searchLean: fakeSearch,
        searchBundled: async (params, queries) => {
            const ids = new Set();
            for (const query of queries) {
                const token = String(query['raw.View']).replace('contains:', '');
                for (const listing of byToken[token] ?? [])
                    ids.add(listing.mlsNumber);
            }
            const merged = [...ids].map((id) => [...Object.values(byToken).flat()].find((listing) => listing.mlsNumber === id));
            const pageSize = Number(params.resultsPerPage);
            return {
                listings: params.listings === false ? [] : merged.slice(0, pageSize),
                count: merged.length,
                page: Number(params.pageNum),
                pageSize,
                numPages: Math.ceil(merged.length / pageSize),
            };
        },
    };
    const schools = {
        passesSchoolFilter: async () => ({ passes: true, allBest: {} }),
    };
    const service = new ExactSearchService(listingsService, schools);
    const first = await service.search({
        filters: {},
        searchOr: [
            { search: 'Ocean', searchFields: 'raw.View' },
            { search: 'Lake', searchFields: 'raw.View' },
        ],
        page: 1,
        pageSize: 2,
    });
    const countOnly = await service.search({
        filters: {},
        searchOr: [
            { search: 'Ocean', searchFields: 'raw.View' },
            { search: 'Lake', searchFields: 'raw.View' },
        ],
        page: 1,
        pageSize: 1,
        listings: false,
    });
    assert.equal(first.count, 3);
    assert.equal(first.numPages, 2);
    assert.deepEqual(first.listings.map((item) => item.mlsNumber), ['O1', 'BOTH']);
    assert.equal(countOnly.count, first.count);
    assert.deepEqual(countOnly.listings, []);
});
test('uses OR within categories and AND across filter categories', async () => {
    resetExactSearchCache();
    const sets = {
        Ocean: ['A', 'B'],
        Lake: ['C'],
        ImpactGlass: ['B', 'C', 'D'],
    };
    const fakeSearch = async (params) => ({
        listings: (sets[String(params.search)] ?? []).map((mlsNumber) => ({
            mlsNumber,
            map: { latitude: '26', longitude: '-80' },
        })),
        numPages: 1,
    });
    const listingsService = {
        search: fakeSearch,
        searchLean: fakeSearch,
        searchBundled: async (params, queries) => {
            const ids = new Set();
            for (const query of queries) {
                const view = String(query['raw.View']).replace('contains:', '');
                const storm = String(query['raw.WindowFeatures']).replace('contains:', '');
                const matches = (sets[view] ?? []).filter((id) => (sets[storm] ?? []).includes(id));
                for (const id of matches)
                    ids.add(id);
            }
            const listings = [...ids].sort().map((mlsNumber) => ({
                mlsNumber,
                map: { latitude: '26', longitude: '-80' },
            }));
            return {
                listings,
                count: listings.length,
                page: 1,
                pageSize: Number(params.resultsPerPage),
                numPages: 1,
            };
        },
    };
    const service = new ExactSearchService(listingsService, {
        passesSchoolFilter: async () => ({ passes: true, allBest: {} }),
    });
    const result = await service.search({
        filters: {},
        searchOrGroups: [
            [
                { search: 'Ocean', searchFields: 'raw.View' },
                { search: 'Lake', searchFields: 'raw.View' },
            ],
            [{ search: 'ImpactGlass', searchFields: 'raw.WindowFeatures' }],
        ],
    });
    assert.equal(result.count, 2);
    assert.deepEqual(result.listings.map((item) => item.mlsNumber), ['B', 'C']);
});
test('expands grouped AND/OR logic into one bundled query payload', () => {
    const result = buildBundledQueries({
        amenitiesAnd: ['Pool'],
        searchOrGroups: [
            [
                { search: 'Ocean', searchFields: 'raw.View' },
                { search: 'Lake', searchFields: 'raw.View' },
            ],
            [
                { search: 'ImpactGlass', searchFields: 'raw.WindowFeatures' },
                { search: 'Shutters', searchFields: 'raw.ExteriorFeatures' },
            ],
        ],
    });
    assert.equal(result.queries.length, 4);
    assert.deepEqual(result.globalAmenities, ['Pool']);
    assert.deepEqual(result.queries[0], {
        'raw.View': 'contains:Ocean',
        'raw.WindowFeatures': 'contains:ImpactGlass',
    });
});
test('ANDs same-field contains tokens across groups instead of overwriting', () => {
    const result = buildBundledQueries({
        searchOrGroups: [
            [
                { search: 'CathedralCeilings', searchFields: 'raw.InteriorFeatures' },
                { search: 'VaultedCeilings', searchFields: 'raw.InteriorFeatures' },
            ],
            [{ search: 'KitchenIsland', searchFields: 'raw.InteriorFeatures' }],
            [{ search: 'WalkInClosets', searchFields: 'raw.InteriorFeatures' }],
        ],
    });
    assert.equal(result.queries.length, 2);
    assert.deepEqual(result.queries[0], {
        'raw.InteriorFeatures': [
            'contains:CathedralCeilings',
            'contains:KitchenIsland',
            'contains:WalkInClosets',
        ],
        operator: 'and:raw.InteriorFeatures',
    });
    assert.deepEqual(result.queries[1], {
        'raw.InteriorFeatures': [
            'contains:VaultedCeilings',
            'contains:KitchenIsland',
            'contains:WalkInClosets',
        ],
        operator: 'and:raw.InteriorFeatures',
    });
});
test('detects when several description groups need fan-out AND', () => {
    assert.equal(requiresDescriptionAndAcrossGroups({
        searchOrGroups: [
            [{ search: 'custom lighting', searchFields: 'details.description' }],
            [{ search: 'summer kitchen', searchFields: 'details.description' }],
        ],
    }), true);
    assert.equal(requiresDescriptionAndAcrossGroups({
        searchOrGroups: [
            [
                { search: 'custom lighting', searchFields: 'details.description' },
                { search: 'summer kitchen', searchFields: 'details.description' },
            ],
        ],
    }), false);
});
test('keeps an exact raw value when searchFields starts with =', () => {
    const result = buildBundledQueries({
        searchOrGroups: [[
                { search: 'Shutters', searchFields: '=raw.CustomProperty_StormProtection' },
                { search: ',Shutters', searchFields: 'raw.CustomProperty_StormProtection' },
            ]],
    });
    assert.deepEqual(result.queries, [
        { 'raw.CustomProperty_StormProtection': 'Shutters' },
        { 'raw.CustomProperty_StormProtection': 'contains:,Shutters' },
    ]);
});
test('uses contains matching for a single structured MLS token', () => {
    const result = buildBundledQueries({
        searchOrGroups: [[
                { search: 'OceanAccess', searchFields: 'raw.WaterfrontFeatures' },
            ]],
    });
    assert.deepEqual(result.queries, [{
            'raw.WaterfrontFeatures': 'contains:OceanAccess',
        }]);
});
test('keeps description keywords on search/searchFields', () => {
    const result = buildBundledQueries({
        searchOrGroups: [[
                { search: 'corner lot', searchFields: 'details.description' },
            ]],
    });
    assert.deepEqual(result.queries, [{
            search: 'corner lot',
            searchFields: 'details.description',
        }]);
});
test('intersects description keyword groups instead of keeping only the last', async () => {
    resetExactSearchCache();
    const sets = {
        'custom lighting': ['A', 'B', 'C'],
        'summer kitchen': ['B', 'C', 'D'],
    };
    let bundledCalls = 0;
    let unfilteredSearchCalls = 0;
    const fakeSearch = async (params) => {
        // Early native path drops keywords and searches the map only — that must
        // not happen for description AND. Hydration by mlsNumber is fine.
        if (!params.search && !params.mlsNumber) {
            unfilteredSearchCalls += 1;
            return {
                listings: ['A', 'B', 'C', 'D', 'E'].map((mlsNumber) => ({
                    mlsNumber,
                    map: { latitude: '26', longitude: '-80' },
                })),
                count: 5,
                page: 1,
                pageSize: 200,
                numPages: 1,
            };
        }
        if (params.mlsNumber) {
            const ids = params.mlsNumber;
            return {
                listings: ids.map((mlsNumber) => ({
                    mlsNumber,
                    map: { latitude: '26', longitude: '-80' },
                })),
                count: ids.length,
                page: 1,
                pageSize: ids.length,
                numPages: 1,
            };
        }
        const ids = sets[String(params.search)] ?? [];
        return {
            listings: ids.map((mlsNumber) => ({
                mlsNumber,
                map: { latitude: '26', longitude: '-80' },
            })),
            count: ids.length,
            page: 1,
            pageSize: 200,
            numPages: 1,
        };
    };
    const listingsService = {
        search: fakeSearch,
        searchLean: fakeSearch,
        searchBundled: async () => {
            bundledCalls += 1;
            throw new Error('description AND must not use overwriting bundled queries');
        },
    };
    const service = new ExactSearchService(listingsService, {
        passesSchoolFilter: async () => ({ passes: true, allBest: {} }),
    });
    const result = await service.search({
        filters: {},
        searchOrGroups: [
            [{ search: 'custom lighting', searchFields: 'details.description' }],
            [{ search: 'summer kitchen', searchFields: 'details.description' }],
        ],
        // Exclude zones used to force the native early path and drop keywords.
        excludeZones: [
            {
                type: 'exclude',
                coords: [
                    [-80.2, 26.1],
                    [-80.1, 26.1],
                    [-80.1, 26.2],
                    [-80.2, 26.2],
                ],
            },
        ],
    });
    assert.equal(bundledCalls, 0);
    assert.equal(unfilteredSearchCalls, 0);
    assert.equal(result.count, 2);
    assert.deepEqual(result.listings.map((item) => item.mlsNumber).sort(), [
        'B',
        'C',
    ]);
});
test('sends keyword exclusions to Repliers as not: in the same query', async () => {
    resetExactSearchCache();
    let scanned = 0;
    let bundledQueries = [];
    const listingsService = {
        searchLean: async () => {
            scanned += 1;
            throw new Error('keyword exclusion must not scan-and-subtract');
        },
        search: async () => {
            throw new Error('keyword exclusion must use the bundled native call');
        },
        searchBundled: async (_params, queries) => {
            bundledQueries = queries;
            return {
                listings: [{ mlsNumber: 'A' }],
                count: 1,
                page: 1,
                pageSize: 24,
                numPages: 1,
            };
        },
    };
    const service = new ExactSearchService(listingsService, {
        passesSchoolFilter: async () => ({ passes: true, allBest: {} }),
    });
    const result = await service.search({
        filters: {},
        searchOrGroups: [
            [{ search: 'dock', searchFields: 'details.description' }],
            [{ search: 'pool', searchFields: '!details.description' }],
        ],
    });
    assert.equal(scanned, 0);
    assert.deepEqual(bundledQueries, [
        { search: 'dock,not:pool', searchFields: 'details.description' },
    ]);
    assert.equal(result.count, 1);
    assert.deepEqual(result.listings.map((item) => item.mlsNumber), ['A']);
});
test('builds a not:-only bundled query for exclusion-only keywords', () => {
    const result = buildBundledQueries({
        searchOrGroups: [
            [{ search: 'pool', searchFields: '!details.description' }],
        ],
    });
    assert.deepEqual(result.queries, [
        { search: 'not:pool', searchFields: 'details.description' },
    ]);
});
test('attaches not: to every branch of a description AND fan-out', async () => {
    resetExactSearchCache();
    const searches = [];
    const fakeSearch = async (params) => {
        if (params.mlsNumber) {
            const ids = params.mlsNumber;
            return {
                listings: ids.map((mlsNumber) => ({ mlsNumber })),
                count: ids.length,
                page: 1,
                pageSize: ids.length,
                numPages: 1,
            };
        }
        searches.push(String(params.search));
        const ids = String(params.search).startsWith('custom lighting')
            ? ['A', 'B']
            : ['B', 'C'];
        return {
            listings: ids.map((mlsNumber) => ({
                mlsNumber,
                map: { latitude: '26', longitude: '-80' },
            })),
            count: ids.length,
            page: 1,
            pageSize: 200,
            numPages: 1,
        };
    };
    const service = new ExactSearchService({
        search: fakeSearch,
        searchLean: fakeSearch,
        searchBundled: async () => {
            throw new Error('description AND must not bundle');
        },
    }, { passesSchoolFilter: async () => ({ passes: true, allBest: {} }) });
    const result = await service.search({
        filters: {},
        searchOrGroups: [
            [{ search: 'custom lighting', searchFields: 'details.description' }],
            [{ search: 'summer kitchen', searchFields: 'details.description' }],
            [{ search: 'pool', searchFields: '!details.description' }],
        ],
    });
    assert.deepEqual(searches.sort(), [
        'custom lighting,not:pool',
        'summer kitchen,not:pool',
    ]);
    assert.equal(result.count, 1);
});
test('uses one native call with pre-subtracted geometry for exclusions', async () => {
    let bundleCalls = 0;
    let ordinaryCalls = 0;
    let allowedMap;
    const listingsService = {
        searchLean: async () => {
            throw new Error('exclusion-only search must not scan listing pages');
        },
        search: async (params) => {
            ordinaryCalls += 1;
            allowedMap = params.map;
            return {
                count: 90,
                listings: [],
                page: 1,
                pageSize: 1,
                numPages: 90,
            };
        },
        searchBundled: async (_params, queries) => {
            bundleCalls += 1;
            const isExcludedArea = queries.some((query) => query.map);
            return {
                count: isExcludedArea ? 10 : 100,
                listings: [],
                page: 1,
                pageSize: 1,
                numPages: isExcludedArea ? 10 : 100,
            };
        },
    };
    const service = new ExactSearchService(listingsService, {});
    const result = await service.search({
        filters: {},
        excludeZones: [
            {
                type: 'exclude',
                coords: [
                    [-80.3, 25.6],
                    [-80.2, 25.6],
                    [-80.2, 25.7],
                ],
            },
        ],
        listings: false,
        pageSize: 1,
    });
    assert.equal(result.count, 90);
    assert.equal(ordinaryCalls, 1);
    assert.equal(bundleCalls, 0);
    assert.equal(typeof allowedMap, 'string');
    assert.ok(JSON.parse(String(allowedMap)).length > 1);
});
test('combines OR branches and exclusions in one bundled native call', async () => {
    let ordinaryCalls = 0;
    let bundleCalls = 0;
    let sentMap;
    const service = new ExactSearchService({
        search: async () => {
            ordinaryCalls += 1;
            return {};
        },
        searchBundled: async (params, queries) => {
            bundleCalls += 1;
            sentMap = params.map;
            assert.equal(queries.length, 2);
            return {
                count: 42,
                listings: Array.from({ length: 24 }, (_, index) => ({
                    mlsNumber: String(index),
                })),
                page: 1,
                pageSize: 24,
                numPages: 2,
            };
        },
    }, {});
    const result = await service.search({
        filters: {
            map: JSON.stringify([[[-81, 25], [-79, 25], [-79, 27], [-81, 27], [-81, 25]]]),
        },
        searchOr: [
            { search: 'Ocean', searchFields: 'raw.View' },
            { search: 'Lake', searchFields: 'raw.View' },
        ],
        excludeZones: [{
                type: 'exclude',
                coords: [[-80.5, 25.5], [-80, 25.5], [-80, 26], [-80.5, 26]],
            }],
    });
    assert.equal(result.count, 42);
    assert.equal(result.listings.length, 24);
    assert.equal(bundleCalls, 1);
    assert.equal(ordinaryCalls, 0);
    assert.equal(typeof sentMap, 'string');
});
test('strips orphaned cluster options from exact listing requests', async () => {
    let sent = {};
    const service = new ExactSearchService({
        searchBundled: async (params) => {
            sent = params;
            return { count: 0, listings: [], page: 1, pageSize: 24, numPages: 1 };
        },
    }, {});
    await service.search({
        filters: {
            aggregates: 'map',
            cluster: true,
            clusterFields: 'mlsNumber',
            clusterPrecision: 12,
            clusterLimit: 200,
            clusterListingsThreshold: 4,
            clusterStatistics: true,
            aggregateStatistics: true,
            search: 'stale-token',
            searchFields: 'details.description',
        },
        searchOr: [
            { search: 'Ocean', searchFields: 'raw.View' },
            { search: 'Lake', searchFields: 'raw.View' },
        ],
    });
    for (const key of [
        'aggregates',
        'cluster',
        'clusterFields',
        'clusterPrecision',
        'clusterLimit',
        'clusterListingsThreshold',
        'clusterStatistics',
        'aggregateStatistics',
        'search',
        'searchFields',
    ]) {
        assert.equal(sent[key], undefined);
    }
});
//# sourceMappingURL=exactSearch.test.js.map