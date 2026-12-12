/**
 * Market Report engine.
 *
 * Runs comprehensive market analysis for any geographic + property scope,
 * fetching Repliers market stats plus sample active and recently sold listings
 * with photos.  Also supports side-by-side Market Comparison (two scopes).
 */
import type { CountyStatsResult } from './stats.js';
export interface MarketReportFilters {
    /** Human-readable label shown in the report header. */
    label: string;
    /** Descriptive slug used as the cache key (auto-generated if omitted). */
    slug?: string;
    city?: string[];
    zip?: string[];
    area?: string[];
    neighborhood?: string[];
    /**
     * Repliers locationId values – supports school districts, MLS location ids,
     * etc.  Mirrors the chip-based locationId flow on the search page.
     */
    locationId?: string[];
    /**
     * Repliers style values, e.g. ['Single Family Residence', 'Condominium'].
     * Mirrors the homeTypes → style mapping on the search page.
     */
    style?: string[];
    /** Repliers class values, e.g. ['residential', 'condo']. */
    propertyClass?: string[];
    minPrice?: number;
    maxPrice?: number;
    minBeds?: number;
    maxBeds?: number;
    minBaths?: number;
    maxBaths?: number;
    minSqft?: number;
    maxSqft?: number;
    minYearBuilt?: number;
    maxYearBuilt?: number;
}
export interface SampleListing {
    mlsNumber?: string;
    address: string;
    price: number;
    beds?: number;
    baths?: number;
    sqft?: number;
    yearBuilt?: number;
    daysOnMarket?: number;
    soldDate?: string;
    listDate?: string;
    status: string;
    /** First photo URL (CDN). */
    photoUrl?: string;
    /** Up to 5 photo URLs for the report gallery. */
    photoUrls?: string[];
    lat?: number;
    long?: number;
    pricePerSqft?: number;
}
export interface MarketReportResult {
    label: string;
    filters: MarketReportFilters;
    stats: CountyStatsResult;
    activeListings: SampleListing[];
    soldListings: SampleListing[];
    generatedAt: string;
}
export interface MarketComparisonResult {
    markets: [MarketReportResult, MarketReportResult];
    generatedAt: string;
}
/**
 * Run a market report for the given filters.
 * Fetches market stats (12 months) + sample active + sold listings with photos.
 * Does NOT persist — call createMarketReport to save.
 */
export declare function runMarketReport(filters: MarketReportFilters): Promise<MarketReportResult>;
/**
 * Run a side-by-side comparison of two markets.
 * Does NOT persist — call createMarketComparison to save.
 */
export declare function runMarketComparison(filtersA: MarketReportFilters, filtersB: MarketReportFilters): Promise<MarketComparisonResult>;
//# sourceMappingURL=marketReport.d.ts.map