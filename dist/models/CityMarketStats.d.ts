import { Document, Model } from 'mongoose';
export interface IMarketTimelineEntry {
    date: string;
    avgSoldPrice: number;
    medSoldPrice: number;
    count: number;
}
export interface ICityMarketStats extends Document {
    city: string;
    citySlug: string;
    county: string;
    /** Average active list price (current snapshot) */
    avgListPrice: number;
    /** Median active list price (current snapshot) */
    medListPrice: number;
    /** Total active listing count (current snapshot) */
    activeListingCount: number;
    /** Monthly sold-price timeline (up to 24 months, unfiltered) */
    timeline: IMarketTimelineEntry[];
    /** Price trend direction computed from oldest vs newest 3-month slice */
    trendDirection: 'up' | 'down' | 'flat';
    /** Absolute trend percentage (e.g. 4.2 means ±4.2%) */
    trendPercentage: number;
    /** Average days on market across timeline window */
    avgDaysOnMarket: number;
    /** Timestamp of last successful sync */
    syncedAt: Date;
    createdAt: Date;
    updatedAt: Date;
}
export declare const CityMarketStatsModel: Model<ICityMarketStats>;
//# sourceMappingURL=CityMarketStats.d.ts.map