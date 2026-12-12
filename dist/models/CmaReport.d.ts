import { Document, Model } from 'mongoose';
import type { CmaComparable, CmaSearchMeta } from '../services/cma.js';
export interface ICmaReportAddress {
    fullText?: string;
    streetNumber?: string;
    streetName?: string;
    streetSuffix?: string;
    unitNumber?: string;
    city?: string;
    zip?: string;
    state?: string;
}
export interface ICmaReportDetails {
    propertyType?: string;
    numBedrooms?: number;
    numBathrooms?: number;
    sqft?: number;
    yearBuilt?: number;
    swimmingPool?: string;
}
export interface ICmaReport extends Document {
    token: string;
    address: ICmaReportAddress;
    details: ICmaReportDetails;
    lat?: number;
    long?: number;
    value: number;
    low: number;
    high: number;
    confidence: number;
    comparablesUsed: number;
    pricePerSqft?: number;
    comparables: CmaComparable[];
    search: CmaSearchMeta;
    createdBy?: string;
    expiresAt: Date;
    createdAt: Date;
    updatedAt: Date;
}
export declare const CmaReportModel: Model<ICmaReport>;
export declare const CMA_REPORT_TTL_DAYS = 90;
//# sourceMappingURL=CmaReport.d.ts.map