import { z } from 'zod';
import { assertWrite, jsonResult } from './helpers.js';
import { runCma } from '../../services/cma.js';
import { createCmaReport } from '../../services/cmaReport.js';
import { runMarketReport, runMarketComparison } from '../../services/marketReport.js';
import { createMarketReport, createMarketComparison } from '../../services/marketReportPersistence.js';
// ─── Property CMA helpers ──────────────────────────────────────────────────────
const addressShape = {
    fullAddress: z
        .string()
        .optional()
        .describe('Full free-text address (preferred when structured parts are unknown)'),
    streetNumber: z.string().optional(),
    streetName: z.string().optional(),
    streetSuffix: z.string().optional(),
    unitNumber: z.string().optional(),
    city: z.string().optional(),
    state: z.string().optional().describe('2-letter state, defaults to FL'),
    zip: z.string().optional(),
};
const detailsShape = {
    propertyType: z
        .string()
        .optional()
        .describe('e.g. "Residential", "Condominium", "Townhouse", "Villa", "Multi Family". ' +
        'Used to filter sold comps by MLS style family (sale only; rentals excluded).'),
    numBedrooms: z.number().optional(),
    numBathrooms: z.number().optional(),
    sqft: z.number().optional().describe('Living area (sq ft)'),
    yearBuilt: z.number().optional(),
    swimmingPool: z.string().optional(),
};
const optionsShape = {
    radiusMiles: z
        .number()
        .optional()
        .describe('Starting search radius in miles (default 0.75). Auto-widens if sparse.'),
    soldMonths: z
        .number()
        .optional()
        .describe('Sold-within window in months (default 6). Widens to 12 if sparse.'),
    livingAreaPct: z
        .number()
        .optional()
        .describe('Living-area band as a fraction, e.g. 0.2 = ±20% (default 0.2).'),
    minComps: z.number().optional().describe('Minimum distinct comps before widening (default 3)'),
    maxComps: z.number().optional().describe('Max comps returned (default 6)'),
    autoWiden: z
        .boolean()
        .optional()
        .describe('Widen radius → sold window → living-area band when sparse (default true)'),
    publicRecordSanity: z
        .boolean()
        .optional()
        .describe('Annotate comps with public-record sqft/year mismatch flags (default true for MCP).'),
    lat: z.number().optional(),
    long: z.number().optional(),
};
function buildInput(args) {
    const address = {
        fullText: typeof args['fullAddress'] === 'string' ? args['fullAddress'] : undefined,
        streetNumber: typeof args['streetNumber'] === 'string' ? args['streetNumber'] : undefined,
        streetName: typeof args['streetName'] === 'string' ? args['streetName'] : undefined,
        streetSuffix: typeof args['streetSuffix'] === 'string' ? args['streetSuffix'] : undefined,
        unitNumber: typeof args['unitNumber'] === 'string' ? args['unitNumber'] : undefined,
        city: typeof args['city'] === 'string' ? args['city'] : undefined,
        state: typeof args['state'] === 'string' ? args['state'] : 'FL',
        zip: typeof args['zip'] === 'string' ? args['zip'] : undefined,
    };
    const details = {
        propertyType: typeof args['propertyType'] === 'string' ? args['propertyType'] : undefined,
        numBedrooms: typeof args['numBedrooms'] === 'number' ? args['numBedrooms'] : undefined,
        numBathrooms: typeof args['numBathrooms'] === 'number' ? args['numBathrooms'] : undefined,
        sqft: typeof args['sqft'] === 'number' ? args['sqft'] : undefined,
        yearBuilt: typeof args['yearBuilt'] === 'number' ? args['yearBuilt'] : undefined,
        swimmingPool: typeof args['swimmingPool'] === 'string' ? args['swimmingPool'] : undefined,
    };
    const options = {};
    if (typeof args['radiusMiles'] === 'number')
        options.radiusMiles = args['radiusMiles'];
    if (typeof args['soldMonths'] === 'number')
        options.soldMonths = args['soldMonths'];
    if (typeof args['livingAreaPct'] === 'number')
        options.livingAreaPct = args['livingAreaPct'];
    if (typeof args['minComps'] === 'number')
        options.minComps = args['minComps'];
    if (typeof args['maxComps'] === 'number')
        options.maxComps = args['maxComps'];
    if (typeof args['autoWiden'] === 'boolean')
        options.autoWiden = args['autoWiden'];
    // MCP defaults to on so agents see assessor mismatches without an extra call.
    options.publicRecordSanity =
        typeof args['publicRecordSanity'] === 'boolean'
            ? args['publicRecordSanity']
            : true;
    if (!address.fullText && !address.city && !address.streetName) {
        throw new Error('Provide fullAddress or city/street address fields');
    }
    return {
        address,
        details,
        lat: typeof args['lat'] === 'number' ? args['lat'] : undefined,
        long: typeof args['long'] === 'number' ? args['long'] : undefined,
        options: Object.keys(options).length ? options : undefined,
    };
}
// ─── Market report helpers ────────────────────────────────────────────────────
/**
 * Market filter schema used by both run_market_report and create_market_report.
 * Mirrors the search page filter set + school district locationId support.
 */
const marketFiltersShape = {
    label: z.string().describe('Human-readable label for this market, e.g. "Boca Raton Condos" or "ZIP 33432"'),
    slug: z.string().optional().describe('Optional short slug used as the cache key (auto-generated from filters if omitted)'),
    // Geography
    city: z.array(z.string()).optional().describe('One or more city names, e.g. ["Boca Raton"]'),
    zip: z.array(z.string()).optional().describe('One or more ZIP codes, e.g. ["33432", "33433"]'),
    area: z.array(z.string()).optional().describe('One or more MLS area/county names, e.g. ["Palm Beach"]'),
    neighborhood: z.array(z.string()).optional().describe('One or more neighborhood names'),
    locationId: z
        .array(z.string())
        .optional()
        .describe('Repliers locationId values for school districts or other location-based filters. ' +
        'Get these from the /api/autosuggest endpoint with type=schoolDistrict.'),
    // Property
    style: z
        .array(z.string())
        .optional()
        .describe('Repliers style values, e.g. ["Single Family Residence"], ["Condominium"], ' +
        '["Townhouse"], ["Villa"]. Mirrors homeTypes on the search page.'),
    propertyClass: z
        .array(z.string())
        .optional()
        .describe('Repliers class values, e.g. ["residential", "condo"]'),
    minPrice: z.number().optional(),
    maxPrice: z.number().optional(),
    minBeds: z.number().optional(),
    maxBeds: z.number().optional(),
    minBaths: z.number().optional(),
    maxBaths: z.number().optional(),
    minSqft: z.number().optional(),
    maxSqft: z.number().optional(),
    minYearBuilt: z.number().optional(),
    maxYearBuilt: z.number().optional(),
};
function buildMarketFilters(args) {
    function strArr(key) {
        const v = args[key];
        if (!v)
            return undefined;
        if (Array.isArray(v))
            return v.map(String).filter(Boolean);
        if (typeof v === 'string')
            return [v];
        return undefined;
    }
    function num(key) {
        const v = args[key];
        if (typeof v === 'number')
            return v;
        if (typeof v === 'string') {
            const n = Number(v);
            return Number.isFinite(n) ? n : undefined;
        }
        return undefined;
    }
    const label = typeof args['label'] === 'string' && args['label'].trim()
        ? args['label'].trim()
        : 'Market Report';
    return {
        label,
        slug: typeof args['slug'] === 'string' ? args['slug'] || undefined : undefined,
        city: strArr('city'),
        zip: strArr('zip'),
        area: strArr('area'),
        neighborhood: strArr('neighborhood'),
        locationId: strArr('locationId'),
        style: strArr('style'),
        propertyClass: strArr('propertyClass'),
        minPrice: num('minPrice'),
        maxPrice: num('maxPrice'),
        minBeds: num('minBeds'),
        maxBeds: num('maxBeds'),
        minBaths: num('minBaths'),
        maxBaths: num('maxBaths'),
        minSqft: num('minSqft'),
        maxSqft: num('maxSqft'),
        minYearBuilt: num('minYearBuilt'),
        maxYearBuilt: num('maxYearBuilt'),
    };
}
function handleNoGeo(err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.startsWith('NO_GEOGRAPHY')) {
        throw new Error(msg.replace('NO_GEOGRAPHY: ', ''));
    }
    throw err;
}
// ─── Tool registration ────────────────────────────────────────────────────────
export function registerCmaTools(server, _ctx, auth) {
    // ── Property CMA ────────────────────────────────────────────────────────────
    server.registerTool('run_cma', {
        title: 'Run Property CMA',
        description: 'Runs a comparative market analysis for a subject property using recent sold MLS comps. ' +
            'Defaults: 0.75 mi radius, sold last 6 months, living area ±20%, same property-type style family, ' +
            'sale only (rentals excluded). Auto-widens radius → sold window → living-area band when sparse. ' +
            'Returns estimate, range, confidence, comps (with photo URLs), and search meta. Does not persist.',
        inputSchema: {
            ...addressShape,
            ...detailsShape,
            ...optionsShape,
        },
    }, async (args) => {
        try {
            const input = buildInput(args);
            const result = await runCma(input);
            return jsonResult({
                estimate: result.value,
                estimateLow: result.low,
                estimateHigh: result.high,
                confidence: result.confidence,
                comparablesUsed: result.comparablesUsed,
                pricePerSqft: result.pricePerSqft,
                comparables: result.comparables,
                lat: result.lat,
                long: result.long,
                search: result.search,
            });
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            if (msg === 'NO_COMPS')
                throw new Error('Not enough comparable sales found for this address.');
            if (msg === 'GEOCODE_FAILED')
                throw new Error('Unable to locate this address. Please verify and try again.');
            throw err;
        }
    });
    server.registerTool('create_cma_report', {
        title: 'Create Property CMA report link',
        description: 'Runs a property CMA and persists a read-only shareable client report (valid 90 days). ' +
            'Returns token, URL, estimate summary, AND the full comparables list with photo URLs. ' +
            'Requires a write-scoped API key. Filters are locked into the snapshot.',
        inputSchema: {
            ...addressShape,
            ...detailsShape,
            ...optionsShape,
        },
    }, async (args) => {
        assertWrite(auth);
        try {
            const input = buildInput(args);
            const report = await createCmaReport({
                ...input,
                createdBy: auth.keyName ? `mcp:${auth.keyName}` : 'mcp',
            });
            return jsonResult({
                token: report.token,
                url: report.url,
                estimate: report.estimate,
                estimateLow: report.estimateLow,
                estimateHigh: report.estimateHigh,
                confidence: report.confidence,
                comparablesUsed: report.comparablesUsed,
                pricePerSqft: report.pricePerSqft,
                // Now includes full comparables + photos in the response
                comparables: report.comparables,
                search: report.search,
                expiresAt: report.expiresAt,
            });
        }
        catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            if (msg === 'NO_COMPS')
                throw new Error('Not enough comparable sales found for this address.');
            if (msg === 'GEOCODE_FAILED')
                throw new Error('Unable to locate this address. Please verify and try again.');
            throw err;
        }
    });
    // ── Market Report ───────────────────────────────────────────────────────────
    server.registerTool('run_market_report', {
        title: 'Run Market Report',
        description: 'Runs a comprehensive market analysis for a filtered market segment (city, ZIP, school district, style, price range, etc.). ' +
            'Returns full market stats (12 months): active inventory, closed sales, median price, days on market, months of supply, ' +
            'absorption rate, price trends, sale-to-list ratio, plus sample active and recently sold listings with photo URLs. ' +
            'Supports school district filtering via locationId (get ids from /api/autosuggest?type=schoolDistrict). ' +
            'Does NOT persist — use create_market_report to save a shareable link.',
        inputSchema: marketFiltersShape,
    }, async (args) => {
        try {
            const filters = buildMarketFilters(args);
            const result = await runMarketReport(filters);
            return jsonResult(result);
        }
        catch (err) {
            handleNoGeo(err);
        }
    });
    server.registerTool('create_market_report', {
        title: 'Create Market Report link',
        description: 'Runs a market report and persists a read-only shareable link (valid 180 days). ' +
            'Returns token, URL, full market stats, and sample listing photos. ' +
            'Requires a write-scoped API key.',
        inputSchema: marketFiltersShape,
    }, async (args) => {
        assertWrite(auth);
        try {
            const filters = buildMarketFilters(args);
            const report = await createMarketReport({
                filters,
                createdBy: auth.keyName ? `mcp:${auth.keyName}` : 'mcp',
            });
            return jsonResult({
                token: report.token,
                url: report.url,
                kind: report.kind,
                label: report.result.label,
                generatedAt: report.result.generatedAt,
                expiresAt: report.expiresAt,
                stats: report.result.stats,
                activeListings: report.result.activeListings,
                soldListings: report.result.soldListings,
            });
        }
        catch (err) {
            handleNoGeo(err);
        }
    });
    // ── Market Comparison ───────────────────────────────────────────────────────
    server.registerTool('run_market_comparison', {
        title: 'Run Market Comparison',
        description: 'Runs a side-by-side comparison of two market segments (e.g. two cities, two ZIP codes, or two school districts). ' +
            'Returns full market stats for each market plus sample listings with photos. ' +
            'Does NOT persist — use create_market_comparison to save a shareable link.',
        inputSchema: {
            marketA: z.object(marketFiltersShape).describe('First market to compare'),
            marketB: z.object(marketFiltersShape).describe('Second market to compare'),
        },
    }, async (args) => {
        try {
            const a = args;
            const filtersA = buildMarketFilters(a.marketA);
            const filtersB = buildMarketFilters(a.marketB);
            const result = await runMarketComparison(filtersA, filtersB);
            return jsonResult(result);
        }
        catch (err) {
            handleNoGeo(err);
        }
    });
    server.registerTool('create_market_comparison', {
        title: 'Create Market Comparison link',
        description: 'Runs a market comparison and persists a read-only shareable link (valid 180 days). ' +
            'Requires a write-scoped API key.',
        inputSchema: {
            marketA: z.object(marketFiltersShape).describe('First market to compare'),
            marketB: z.object(marketFiltersShape).describe('Second market to compare'),
        },
    }, async (args) => {
        assertWrite(auth);
        try {
            const a = args;
            const filtersA = buildMarketFilters(a.marketA);
            const filtersB = buildMarketFilters(a.marketB);
            const report = await createMarketComparison({
                filtersA,
                filtersB,
                createdBy: auth.keyName ? `mcp:${auth.keyName}` : 'mcp',
            });
            return jsonResult({
                token: report.token,
                url: report.url,
                kind: report.kind,
                expiresAt: report.expiresAt,
                markets: report.result.markets.map((m) => ({
                    label: m.label,
                    generatedAt: m.generatedAt,
                    stats: m.stats,
                    activeListings: m.activeListings,
                    soldListings: m.soldListings,
                })),
            });
        }
        catch (err) {
            handleNoGeo(err);
        }
    });
}
//# sourceMappingURL=cma.js.map