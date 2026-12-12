/**
 * Home-value biweekly subscription: persist opt-ins, send initial + scheduled
 * valuation emails with comps, and support admin preview/test.
 */
import { type IHomeValueAddress, type IHomeValueDetails } from '../models/HomeValueSubscription.js';
import { type CmaComparable, type CmaResult } from './cma.js';
export declare const HOME_VALUE_UPDATES_TAG = "Home Value Updates";
export declare const BIWEEKLY_MS: number;
/** One-time report rows use this nextSendAt so the biweekly cron never picks them up. */
export declare const HOME_VALUE_BIWEEKLY_PAUSED: Date;
export interface SubscribeInput {
    email: string;
    name?: string;
    phone?: string;
    /** SiteUser._id when saving while authenticated. */
    siteUserId?: string;
    address: IHomeValueAddress;
    details: IHomeValueDetails;
    lat?: number;
    long?: number;
    /** Precomputed CMA result from the same submit (avoids a second Repliers round-trip). */
    estimate?: CmaResult;
    suresendLeadId?: string;
    /** When false, persist the estimate but skip the initial email. Default true. */
    sendInitialEmail?: boolean;
    /** When true, schedule biweekly valuation emails and apply the CRM tag. Default false. */
    biweeklyOptIn?: boolean;
}
/** Public DTO for restoring a signed-in user's last home valuation. */
export interface SavedHomeValueDto {
    subscriptionId: string;
    email: string;
    address: IHomeValueAddress & {
        fullText?: string;
        display?: string;
    };
    details: IHomeValueDetails;
    lat?: number;
    long?: number;
    estimate: {
        value: number;
        low: number;
        high: number;
    };
    comparables: CmaComparable[];
    reportToken?: string;
    reportUrl?: string;
    updatedAt: string;
}
export declare function subscribeHomeValue(input: SubscribeInput): Promise<{
    subscriptionId: string;
    emailed: boolean;
    reportToken?: string;
    reportUrl?: string;
}>;
/** Latest saved valuation for a site user (by email and/or siteUserId). */
export declare function getSavedHomeValueForAccount(input: {
    email: string;
    siteUserId?: string;
}): Promise<SavedHomeValueDto | null>;
export declare function unsubscribeByToken(token: string): Promise<{
    ok: boolean;
}>;
export declare function processDueHomeValueUpdates(limit?: number): Promise<{
    processed: number;
    sent: number;
    failed: number;
}>;
export declare function previewHomeValue(input: {
    address: IHomeValueAddress;
    details: IHomeValueDetails;
    lat?: number;
    long?: number;
    toName?: string;
}): Promise<{
    estimate: CmaResult;
    html: string;
    subject: string;
    text: string;
    reportUrl: string;
    reportToken: string;
}>;
export declare function sendTestHomeValueEmail(input: {
    toEmail: string;
    toName?: string;
    address: IHomeValueAddress;
    details: IHomeValueDetails;
    lat?: number;
    long?: number;
}): Promise<{
    estimate: CmaResult;
    messageId: string | null;
    reportUrl: string;
}>;
//# sourceMappingURL=homeValueSubscription.d.ts.map