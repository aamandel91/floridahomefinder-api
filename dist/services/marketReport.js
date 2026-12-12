/**
 * Market Report engine.
 *
 * Runs comprehensive market analysis for any geographic + property scope,
 * fetching Repliers market stats plus sample active and recently sold listings
 * with photos.  Also supports side-by-side Market Comparison (two scopes).
 */
import { repliersListings as repliersListingsInstance } from './instances.js';
import { statsService } from './instances.js';
import { RplLastStatus, RplStandardStatus, RplStatus } from '../types/repliers.js';
// ─── Board IDs ─────────────────────────────────────────────────────────────────
const BOARD_IDS = (() => {
    const raw = process.env['APP_DEFAULTS_BOARDIDS'] ?? '175,177';
    return raw.split(',').map(Number).filter(Boolean);
})();
// ─── Helpers ───────────────────────────────────────────────────────────────────
function formatAddress(address) {
    if (!address)
        return 'Address on file';
    const street = [
        address['streetNumber'],
        address['streetDirectionPrefix'] || address['streetDirection'],
        address['streetName'],
        address['streetSuffix'],
    ]
        .filter(Boolean)
        .map(String)
        .join(' ');
    const unit = address['unitNumber'] || address['unitNum'];
    const city = address['city'] ? String(address['city']) : '';
    const zip = address['zip'] || address['postalCode'];
    return [
        unit ? `${street} #${unit}` : street,
        city,
        zip ? String(zip) : '',
    ]
        .filter(Boolean)
        .join(', ') || 'Address on file';
}
function photoUrls(images, max = 5) {
    if (!Array.isArray(images))
        return [];
    return images
        .slice(0, max)
        .map((img) => {
        if (typeof img !== 'string' || !img)
            return '';
        return img.startsWith('http') ? img : `https://cdn.repliers.io/${img}?class=medium`;
    })
        .filter(Boolean);
}
function mapListing(l, isSold) {
    const listing = l;
    const details = (listing.details ?? {});
    const map = (listing.map ?? {});
    const address = (listing.address ?? {});
    const imgs = photoUrls(listing.images, 5);
    const price = isSold
        ? parseFloat(String(listing.soldPrice ?? 0))
        : parseFloat(String(listing.listPrice ?? listing.price ?? 0));
    const sqft = parseFloat(String(details.sqft ?? details.grossArea ?? 0)) || undefined;
    const beds = parseFloat(String(details.numBedrooms ?? details.numBeds ?? 0)) || undefined;
    const baths = parseFloat(String(details.numBathrooms ?? details.numBaths ?? 0)) || undefined;
    const yearBuilt = parseInt(String(details.yearBuilt ?? 0), 10) || undefined;
    const dom = parseInt(String(details.daysOnMarket ?? listing.daysOnMarket ?? 0), 10) || undefined;
    const lat = parseFloat(String(map.latitude ?? map.lat ?? 0)) || undefined;
    const long = parseFloat(String(map.longitude ?? map.long ?? 0)) || undefined;
    const ppsf = sqft && price ? Math.round(price / sqft) : undefined;
    return {
        mlsNumber: listing.mlsNumber ? String(listing.mlsNumber) : undefined,
        address: formatAddress(address),
        price,
        beds,
        baths,
        sqft,
        yearBuilt,
        daysOnMarket: dom,
        soldDate: listing.soldDate ? String(listing.soldDate) : undefined,
        listDate: listing.listDate ? String(listing.listDate) : undefined,
        status: isSold ? 'sold' : 'active',
        photoUrl: imgs[0],
        photoUrls: imgs,
        lat,
        long,
        pricePerSqft: ppsf,
    };
}
/** Build Repliers geo + property params from filters (shared by active and sold queries). */
function buildGeoAndPropParams(filters) {
    const geo = {};
    if (filters.city?.length)
        geo['city'] = filters.city;
    if (filters.zip?.length)
        geo['zip'] = filters.zip;
    if (filters.area?.length)
        geo['area'] = filters.area;
    if (filters.neighborhood?.length)
        geo['neighborhood'] = filters.neighborhood;
    if (filters.locationId?.length)
        geo['locationId'] = filters.locationId;
    const prop = {};
    if (filters.style?.length)
        prop['style'] = filters.style;
    if (filters.propertyClass?.length)
        prop['class'] = filters.propertyClass;
    if (filters.minPrice != null)
        prop['minPrice'] = filters.minPrice;
    if (filters.maxPrice != null)
        prop['maxPrice'] = filters.maxPrice;
    if (filters.minBeds != null)
        prop['minBeds'] = filters.minBeds;
    if (filters.maxBeds != null)
        prop['maxBeds'] = filters.maxBeds;
    if (filters.minBaths != null)
        prop['minBaths'] = filters.minBaths;
    if (filters.maxBaths != null)
        prop['maxBaths'] = filters.maxBaths;
    if (filters.minSqft != null)
        prop['minSqft'] = filters.minSqft;
    if (filters.maxSqft != null)
        prop['maxSqft'] = filters.maxSqft;
    if (filters.minYearBuilt != null)
        prop['minYearBuilt'] = filters.minYearBuilt;
    if (filters.maxYearBuilt != null)
        prop['maxYearBuilt'] = filters.maxYearBuilt;
    return { ...geo, ...prop };
}
async function fetchSampleActive(filters, limit = 9) {
    try {
        const params = {
            boardId: BOARD_IDS,
            type: 'sale',
            standardStatus: [RplStandardStatus.Active, RplStandardStatus.ComingSoon],
            resultsPerPage: limit,
            sortBy: 'updatedOnDesc',
            fields: 'mlsNumber,listPrice,address,details,map,images,listDate',
            ...buildGeoAndPropParams(filters),
        };
        const resp = await repliersListingsInstance.search(params);
        const listings = (resp.listings ?? []);
        return listings.map((l) => mapListing(l, false));
    }
    catch (err) {
        console.error('[marketReport] fetchSampleActive error:', err instanceof Error ? err.message : err);
        return [];
    }
}
async function fetchSampleSold(filters, limit = 9) {
    const minDate = new Date();
    minDate.setMonth(minDate.getMonth() - 6);
    const soldMinDate = minDate.toISOString().split('T')[0];
    try {
        const params = {
            boardId: BOARD_IDS,
            type: 'sale',
            status: [RplStatus.U],
            lastStatus: [RplLastStatus.Sld],
            minSoldDate: soldMinDate,
            resultsPerPage: limit,
            sortBy: 'soldDateDesc',
            fields: 'mlsNumber,soldPrice,listPrice,address,details,map,images,soldDate',
            ...buildGeoAndPropParams(filters),
        };
        const resp = await repliersListingsInstance.search(params);
        const listings = (resp.listings ?? []);
        return listings.map((l) => mapListing(l, true));
    }
    catch (err) {
        console.error('[marketReport] fetchSampleSold error:', err instanceof Error ? err.message : err);
        return [];
    }
}
function filtersToSlug(filters) {
    if (filters.slug)
        return filters.slug;
    const parts = [];
    if (filters.city?.length)
        parts.push(filters.city.join('-'));
    if (filters.zip?.length)
        parts.push(filters.zip.join('-'));
    if (filters.area?.length)
        parts.push(filters.area.join('-'));
    if (filters.locationId?.length)
        parts.push('loc-' + filters.locationId.join('-'));
    if (filters.style?.length)
        parts.push(filters.style.map((s) => s.replace(/\s+/g, '')).join('-'));
    return parts.join('_').toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'market';
}
/** Build the `MarketStatsScope` passed to StatsService from report filters. */
function toStatsScope(filters) {
    return {
        city: filters.city,
        zip: filters.zip,
        area: filters.area,
        neighborhood: filters.neighborhood,
        locationId: filters.locationId,
        minPrice: filters.minPrice,
        maxPrice: filters.maxPrice,
        propertyClass: filters.propertyClass,
        style: filters.style,
    };
}
// ─── Public API ───────────────────────────────────────────────────────────────
/**
 * Run a market report for the given filters.
 * Fetches market stats (12 months) + sample active + sold listings with photos.
 * Does NOT persist — call createMarketReport to save.
 */
export async function runMarketReport(filters) {
    const slug = filtersToSlug(filters);
    const scope = toStatsScope(filters);
    const hasGeo = (filters.city?.length ?? 0) > 0 ||
        (filters.zip?.length ?? 0) > 0 ||
        (filters.area?.length ?? 0) > 0 ||
        (filters.neighborhood?.length ?? 0) > 0 ||
        (filters.locationId?.length ?? 0) > 0;
    if (!hasGeo) {
        throw new Error('NO_GEOGRAPHY: Provide at least one of city, zip, area, neighborhood, or locationId');
    }
    const [stats, activeListings, soldListings] = await Promise.all([
        statsService.computeMarketReport(filters.label, slug, scope),
        fetchSampleActive(filters),
        fetchSampleSold(filters),
    ]);
    return {
        label: filters.label,
        filters,
        stats,
        activeListings,
        soldListings,
        generatedAt: new Date().toISOString(),
    };
}
/**
 * Run a side-by-side comparison of two markets.
 * Does NOT persist — call createMarketComparison to save.
 */
export async function runMarketComparison(filtersA, filtersB) {
    const [marketA, marketB] = await Promise.all([
        runMarketReport(filtersA),
        runMarketReport(filtersB),
    ]);
    return {
        markets: [marketA, marketB],
        generatedAt: new Date().toISOString(),
    };
}
//# sourceMappingURL=marketReport.js.map