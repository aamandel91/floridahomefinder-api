import type { StatsCommunitiesDto, StatsNeighborhoodsrankingDto, StatsWidgetsDto } from '../validate/stats.js';
import RepliersListings, { RplListingsSearchResponse, RplRollingPeriodName } from './repliers/listings.js';
import { Cached } from '../lib/decorators/cached.js';
import type { DataCommunities } from './stats/communities.js';
export interface CountyMetric {
    current: number | null;
    prior: number | null;
    pctChange: number | null;
    direction: 'up' | 'down' | 'flat' | null;
}
export type MarketCondition = 'strong_seller' | 'seller' | 'balanced' | 'buyer' | 'strong_buyer';
export interface MarketTimelineMonth {
    month: string;
    newListings: number | null;
    soldCount: number | null;
    medianSoldPrice: number | null;
    /** Median days on market for the closing month (med-daysOnMarket). */
    avgDom: number | null;
    soldPriceSqft: number | null;
}
export interface CountyStatsResult {
    county: string;
    countySlug: string;
    scope?: 'county' | 'city' | 'segment' | 'club';
    activeInventory: CountyMetric;
    /** Active Under Contract + Pending — homes under contract, not for-sale inventory. */
    underContract: CountyMetric;
    /** Median days on market (med-daysOnMarket .med). Response key stays avgDom. */
    avgDom: CountyMetric;
    medianSalesPrice: CountyMetric;
    newListings: CountyMetric;
    closedSales: CountyMetric;
    dollarVolume: CountyMetric;
    /** Months of supply = Active+Coming Soon ÷ (homes sold/month over previous 3 months) */
    monthsOfInventory: CountyMetric;
    /** Average homes sold per month over the previous 3 complete months */
    soldPerMonth: CountyMetric;
    /** Monthly absorption % = (soldPerMonth ÷ for-sale inventory) × 100 */
    absorptionRate: CountyMetric;
    medianListPrice: CountyMetric;
    /** Last 3 months median sold vs 3 months prior */
    priceTrend: CountyMetric;
    listPriceSqft: CountyMetric;
    soldPriceSqft: CountyMetric;
    /**
     * Median sold price ÷ median list price of those same closed sales × 100.
     * Both medians come from the sold query, so each side is the homes that
     * actually closed — not today's active inventory.
     */
    saleToListRatio: CountyMetric;
    /** % of closed sales that sold above their own list price (pct-aboveBelowList). */
    aboveAskingPct: number | null;
    /** % of closed sales that sold below their own list price (pct-aboveBelowList). */
    belowAskingPct: number | null;
    marketCondition: MarketCondition | null;
    timeline: MarketTimelineMonth[];
    /** Plain-English 7th-grade reading level summary of the numbers */
    interpretation: string;
    updatedAt: string;
}
export interface MarketStatsScope {
    /** Repliers map parameter: JSON MultiPolygon. When set, named geo filters are ignored. */
    map?: string;
    area?: string[];
    city?: string[];
    neighborhood?: string[];
    zip?: string[];
    /**
     * Repliers locationId values (e.g. school district, MLS neighborhood ids).
     * Pass the numeric/string ids returned by the locations/autosuggest API.
     */
    locationId?: string[];
    minPrice?: number;
    maxPrice?: number;
    propertyClass?: string[];
    style?: string[];
}
/** Repliers `pct-aboveBelowList` → statistics.aboveBelowList.{above,below} as whole percents. */
export declare function readAboveBelowList(statistics: unknown): {
    above: number | null;
    below: number | null;
};
/** Data-driven plain-English summary at roughly a 7th-grade reading level. */
export declare function buildMarketInterpretation(place: string, stats: Pick<CountyStatsResult, 'activeInventory' | 'soldPerMonth' | 'monthsOfInventory' | 'marketCondition' | 'medianSalesPrice' | 'avgDom' | 'priceTrend' | 'newListings' | 'absorptionRate' | 'listPriceSqft' | 'soldPriceSqft' | 'saleToListRatio' | 'aboveAskingPct' | 'belowAskingPct'>, options?: {
    paceMonths?: 3 | 12;
    omitSupplyNarrative?: boolean;
}): string;
/** Sync active inventory + derived MOI with the search/map polygon count. */
export declare function applyClubHeadlineToMarketStats(result: CountyStatsResult, headline: {
    activeCount: number;
    medianListPrice?: number | null;
}): void;
interface FetchStats {
    neighborhood: string;
    monthlyChange: PeriodAvgStats;
    threeMonthChange: PeriodAvgStats;
    yoyChange: PeriodAvgStats;
}
type FetchStatsReturn = Array<FetchStats>;
interface WidgetsReturn {
}
interface PeriodAvgStats {
    change: number;
    avgCurrent: number;
    avgPrevious: number;
}
export default class StatsService {
    private repliers;
    private data;
    constructor(repliers: RepliersListings, data: DataCommunities);
    getSum<T extends string>(records: Record<string, Record<T, number>> | undefined, field: T): number;
    widgets(params: StatsWidgetsDto): Promise<WidgetsReturn | Cached<WidgetsReturn>>;
    calcPeriodAvg(stats: RplListingsSearchResponse, key: RplRollingPeriodName, currPeriodStart: string, prevPeriodStart: string): PeriodAvgStats;
    fetchStats(params: Pick<StatsNeighborhoodsrankingDto, 'class'>): Promise<FetchStatsReturn | Cached<FetchStatsReturn>>;
    getDistrictIds(community: string): number[];
    getCommunities(params: StatsCommunitiesDto): import("./stats/communities.js").DataCommunitiesPlain;
    /**
     * Core market-stats computation for any geographic scope.
     * Never cached directly — callers decide caching based on filter presence.
     */
    private _computeMarketStats;
    private _computeCountyStats;
    private persistMarketStats;
    private refreshMarketStatsCached;
    /**
     * Fresh Keyv entry + long-lived lastGood. On fresh miss, serve stale
     * immediately and refresh in the background so dashboards never block on
     * a cold 8-way Repliers fan-out when cron/warm has run before.
     */
    private marketStatsCached;
    countyStatsAll(countyName: string, countySlug: string): Promise<CountyStatsResult | Cached<CountyStatsResult>>;
    countyStats(countyName: string, countySlug: string, propertyClass?: string[], style?: string[], extras?: Pick<MarketStatsScope, 'neighborhood' | 'minPrice'>): Promise<CountyStatsResult | Cached<CountyStatsResult>>;
    cityStatsAll(cityName: string, citySlug: string): Promise<CountyStatsResult | Cached<CountyStatsResult>>;
    cityStats(cityName: string, citySlug: string, propertyClass?: string[], style?: string[], extras?: Pick<MarketStatsScope, 'neighborhood' | 'minPrice'>): Promise<CountyStatsResult | Cached<CountyStatsResult>>;
    /**
     * Club dashboard from the same homes as GET /clubs/slug/:slug/listings:
     * boundary search, subdivision/neighborhood scope, post-filter, address
     * dedupe. Active and sold are two cached listing searches (not the 8-way
     * statistics fan-out). A boundary edit changes the cache key.
     */
    clubStats(club: ClubInventoryClub): Promise<CountyStatsResult>;
    private _computeClubStatsFromInventory;
    /**
     * Run market stats for any arbitrary scope (city/zip/area/locationId/style/class/price).
     * Never cached — callers choose their own caching strategy.
     */
    computeMarketReport(label: string, slug: string, scope: MarketStatsScope): Promise<CountyStatsResult>;
}
export interface ClubInventoryClub {
    name: string;
    slug: string;
    boundary?: unknown;
    excludeBoundary?: unknown;
    repliersFilters?: {
        map?: unknown;
        city?: string[] | null;
        neighborhood?: string[] | null;
        area?: string[] | null;
        zip?: string[] | null;
    } | null;
}
export {};
//# sourceMappingURL=stats.d.ts.map