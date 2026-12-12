import { Document, Model } from 'mongoose';
import type { CmaComparable } from '../services/cma.js';
export type HomeValueSubscriptionStatus = 'active' | 'unsubscribed' | 'failed';
export interface IHomeValueAddress {
    fullText?: string;
    streetNumber?: string;
    streetName?: string;
    streetSuffix?: string;
    unitNumber?: string;
    city?: string;
    zip?: string;
    state?: string;
}
export interface IHomeValueDetails {
    propertyType?: string;
    numBedrooms?: number;
    numBathrooms?: number;
    sqft?: number;
    yearBuilt?: number;
    swimmingPool?: string;
}
export interface IHomeValueSubscription extends Document {
    email: string;
    name?: string;
    phone?: string;
    /** SiteUser._id when the valuation was saved while signed in. */
    siteUserId?: string;
    /** Lowercased email + normalized address key for active-row uniqueness. */
    normalizedAddress: string;
    address: IHomeValueAddress;
    details: IHomeValueDetails;
    lat?: number;
    long?: number;
    lastValue?: number;
    lastLow?: number;
    lastHigh?: number;
    lastComparables?: CmaComparable[];
    /** Token for the latest CMA report snapshot (/cma/:token). */
    lastReportToken?: string;
    lastSentAt?: Date;
    nextSendAt: Date;
    /** When false, only the one-time report is sent; biweekly cron skips this row. */
    biweeklyOptIn?: boolean;
    optInAt: Date;
    unsubscribedAt?: Date | null;
    status: HomeValueSubscriptionStatus;
    suresendLeadId?: string;
    unsubscribeToken: string;
    lastError?: string;
    createdAt: Date;
    updatedAt: Date;
}
export declare function normalizeHomeValueAddress(address: IHomeValueAddress): string;
export declare const HomeValueSubscriptionModel: Model<IHomeValueSubscription>;
//# sourceMappingURL=HomeValueSubscription.d.ts.map