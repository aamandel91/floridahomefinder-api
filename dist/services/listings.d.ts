import RepliersService from './repliers.js';
import type { RplListingsCountDto, RplListingsLocationsDto, RplListingsSearchDto, RplListingsSimilarDto, RplListingsSingleDto, RplNlpDto } from '../validate/listings.js';
import { RplListingsLocationsResponse, RplListingsSingleResponse } from './repliers/listings.js';
import { Cached } from '../lib/decorators/cached.js';
import { type AppConfig } from '../config.js';
export default class ListingsService {
    private repliers;
    private config;
    private _searchResultCache;
    private _lastGoodSearchCache;
    private get searchResultCache();
    private get lastGoodSearchCache();
    private inFlight;
    constructor(repliers: RepliersService, config: AppConfig);
    private ensureRequiredFields;
    /**
     * Internal exact-search scan. Applies the same tenant/geographic gates as
     * search(), but preserves the caller's lean field list so exhaustive ID
     * scans do not retain thousands of full listing payloads.
     */
    searchLean(params: RplListingsSearchDto): Promise<import("./repliers/listings.js").RplListingsSearchResponse>;
    /**
     * Repliers-native bundled search. Global filters are applied to every query;
     * Repliers merges, deduplicates, sorts, counts, and paginates the union.
     */
    searchBundled(params: RplListingsSearchDto, queries: Array<Record<string, unknown>>): Promise<import("./repliers/listings.js").RplListingsSearchResponse>;
    search(params: RplListingsSearchDto): Promise<unknown>;
    count(params: RplListingsCountDto): Promise<import("./repliers/listings.js").RplListingsSearchResponse>;
    similar(params: RplListingsSimilarDto): Promise<import("./repliers/listings.js").RplListingsSimilarResponse>;
    single(params: RplListingsSingleDto): Promise<RplListingsSingleResponse>;
    /**
     * Throws a 404-equivalent ApiError if the listing's neighborhood is outside
     * the club-community scope for the `club-communities-only` tenant.
     *
     * - No-op for tenants with `listingFilter: 'all'`.
     * - No-op when no Areas are published (the scope is empty and we don't want
     *   to 404 everything during a fresh deploy).
     * - Listings with no `address.neighborhood` are passed through to avoid
     *   dropping valid club properties with incomplete data.
     */
    private validateClubCommunityScope;
    private validateAvailability;
    private areaExist;
    private cityExist;
    private neighborhoodExist;
    private copyArea;
    private copyCity;
    private copyNeighborhood;
    private removeEmptyNeighborhoods;
    private removeEmptyCities;
    private removeEmptyLocations;
    private removeCoordinates;
    private removeExtraBoards;
    private removeExtraAreas;
    locations(params: RplListingsLocationsDto): Promise<RplListingsLocationsResponse | Cached<RplListingsLocationsResponse>>;
    /**
     * Build a Repliers-shaped locations tree from published City documents when
     * `/listings/locations` returns no boards for this API key.
     */
    private buildLocationsFromCities;
    /**
     * For the `club-communities-only` tenant, removes neighborhoods from the
     * locations response that are not in the allowed set, then prunes cities and
     * areas that become empty.  No-op for other tenants or when the scope is
     * empty (fresh deploy / no published Areas).
     */
    private filterLocationsToClubScope;
    nlp(params: RplNlpDto): Promise<import("./repliers/listings.js").RplNlpResponse>;
}
//# sourceMappingURL=listings.d.ts.map