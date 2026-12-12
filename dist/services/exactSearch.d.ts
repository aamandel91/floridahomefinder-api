import type { RplListingsSearchDto } from '../validate/listings.js';
import type { RplListingsSingle } from './repliers/listings.js';
import type ListingsService from './listings.js';
import type SchoolsLookupService from './schoolsLookup.js';
import type { SchoolLevelFilter } from './schoolsLookup.js';
export type SearchToken = {
    search: string;
    searchFields: string;
};
export type RadiusCenter = {
    lat: string;
    long: string;
    radius: number;
};
export type PolygonZone = {
    type: 'exclude';
    coords: [number, number][];
};
export interface ExactSearchRequest {
    filters: Omit<RplListingsSearchDto, 'app_state'>;
    amenitiesAnd?: string[];
    amenitiesOr?: string[];
    searchOr?: SearchToken[];
    searchOrGroups?: SearchToken[][];
    schoolRadiusCenters?: RadiusCenter[];
    schoolRating?: number;
    /** Upper bound on the 1–10 school rating scale. 0 or omitted = no maximum. */
    schoolRatingMax?: number;
    schoolLevel?: SchoolLevelFilter;
    excludeZones?: PolygonZone[];
    page?: number;
    pageSize?: number;
    listings?: boolean;
    sortBy?: string;
    appState?: RplListingsSearchDto['app_state'];
}
type Listing = RplListingsSingle & Record<string, unknown>;
export declare const resetExactSearchCache: () => void;
/** Deduplicated `-term` keyword exclusions targeting public remarks. */
export declare const descriptionExclusionTerms: (tokens: SearchToken[]) => string[];
/**
 * Repliers natively excludes keywords inside the `search` value:
 * `search=dock,not:pool&searchFields=details.description` returns dock
 * listings without pool in one call — no scan-and-subtract pass.
 */
export declare const withDescriptionExclusions: (search: string, terms: string[]) => string;
/**
 * Public remarks use a single search/searchFields pair per Repliers query.
 * Several description groups must AND via fan-out intersection, not bundling.
 */
export declare const requiresDescriptionAndAcrossGroups: ({ searchOr, searchOrGroups, }: Pick<ExactSearchRequest, "searchOr" | "searchOrGroups">) => boolean;
export declare const withoutBundledConflicts: <T extends object>(params: T, queries: Array<Record<string, unknown>>) => T;
export declare const buildBundledQueries: ({ amenitiesAnd, amenitiesOr, searchOr, searchOrGroups, schoolRadiusCenters, }: Pick<ExactSearchRequest, "amenitiesAnd" | "amenitiesOr" | "searchOr" | "searchOrGroups" | "schoolRadiusCenters">) => {
    globalAmenities?: string[];
    queries: Array<Record<string, unknown>>;
};
export declare const unionSets: (sets: Set<string>[]) => Set<string>;
export declare const intersectSets: (sets: Set<string>[]) => Set<string>;
export declare const sortExactListings: (listings: Listing[], sortBy: string | undefined) => Listing[];
export default class ExactSearchService {
    private listingsService;
    private schoolsLookupService;
    constructor(listingsService: ListingsService, schoolsLookupService: SchoolsLookupService);
    /**
     * Fast school-filter search. Instead of scanning ALL matching pages (which
     * can be tens of thousands of listings for large South FL bounding boxes),
     * this fetches a single inflated Repliers page, deduplicates lookup coords
     * by ~550 m grid cell, and runs LiveBy school checks at a bounded concurrency.
     *
     * `filters.map` must already have exclude-zone clipping applied before calling.
     */
    private windowedSchoolSearch;
    private scanBranch;
    /**
     * One Repliers search when the school-zone map fits. Otherwise each disjoint
     * piece is searched on its own and the pages are merged in sort order.
     * A listing in the global top K is in the top K of its own piece, so fetching
     * K rows from each piece is enough to build that page.
     */
    private searchBySchoolMaps;
    search(request: ExactSearchRequest): Promise<{
        count: number;
        listings: Listing[];
        page: number;
        pageSize: number;
        numPages: number;
        statistics: {};
        totalBeforeSchoolFilter: number;
        totalAfterSchoolFilter: number;
        schoolDataByMlsNumber: {};
    }>;
}
export {};
//# sourceMappingURL=exactSearch.d.ts.map