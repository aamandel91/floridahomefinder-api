import { Document, Model } from 'mongoose';
export interface ISampleListing {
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
    photoUrl?: string;
    photoUrls?: string[];
    lat?: number;
    long?: number;
    pricePerSqft?: number;
}
export interface IMarketFilters {
    label: string;
    slug?: string;
    city?: string[];
    zip?: string[];
    area?: string[];
    neighborhood?: string[];
    locationId?: string[];
    style?: string[];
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
export type MarketReportKind = 'report' | 'comparison';
export interface IMarketReport extends Document {
    token: string;
    kind: MarketReportKind;
    /** For single reports */
    filters?: IMarketFilters;
    /** For comparison reports */
    filtersA?: IMarketFilters;
    filtersB?: IMarketFilters;
    /** Full result JSON (stored as mixed/object to avoid schema churn). */
    result: Record<string, unknown>;
    createdBy?: string;
    expiresAt: Date;
    createdAt: Date;
    updatedAt: Date;
}
export declare const MarketReportModel: Model<IMarketReport>;
export declare const MARKET_REPORT_TTL_DAYS = 180;
//# sourceMappingURL=MarketReport.d.ts.map