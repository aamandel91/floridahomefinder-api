import { type EngagementTokenPayload } from '../lib/emailEngagementToken.js';
import type { LeadActivity } from './leadActivity.js';
/**
 * Lead-engagement tracking for every listing email we send (site digests,
 * CRM batch drips, CRM welcome emails, Repliers listing alerts).
 *
 * - Clicks: listing hrefs carry utm_medium=email plus a signed `le` token.
 *   When the lead lands, the site calls POST /api/email-engagement/click and
 *   we record the click event against the SureSend person — identified by
 *   email, no login required.
 * - Opens: each HTML body gets a 1px pixel, GET /api/email-engagement/open/<token>.
 *   Informational only; deduped to one open event per recipient/campaign/day
 *   (mail clients re-fetch pixels aggressively).
 */
export declare const ENGAGEMENT_LOG_COLLECTION = "email_engagement_log";
/** 1x1 transparent GIF. */
export declare const PIXEL_GIF: Buffer<ArrayBuffer>;
type EngagementInput = {
    email: string;
    campaign?: string;
};
/** Append engagement params (utm_medium=email + signed lead token) to a listing URL. */
export declare function trackedListingUrl(baseUrl: string, input: EngagementInput & {
    mlsNumber?: string;
}): string;
/** Relative URL for the open pixel (serve same-origin through the site rewrite). */
export declare function openPixelPath(input: EngagementInput): string;
/** HTML img tag for the open pixel. */
export declare function openPixelTag(siteUrl: string, input: EngagementInput): string;
export declare function buildEmailClickActivity(input: {
    email: string;
    mlsNumber?: string;
    campaign?: string;
    landingUrl?: string;
    property?: {
        mlsNumber: string;
        address?: string;
        price?: number;
        url?: string;
    };
}): LeadActivity;
export declare function buildEmailOpenActivity(input: EngagementInput): LeadActivity;
/**
 * Record an email click. Returns the verified payload, or null when the token
 * is invalid/expired (caller should still respond OK — the lead just isn't
 * identified).
 */
export declare function resolveClickToken(token: string): Promise<EngagementTokenPayload | null>;
export declare function buildClickActivityFromToken(token: string, landingUrl?: string): Promise<LeadActivity | null>;
/**
 * Record an email open. Deduped to one open event per recipient/campaign/
 * Eastern day — returns true only when the open is fresh (event should fire).
 */
export declare function claimEmailOpen(token: string): Promise<{
    activity: LeadActivity;
    fresh: boolean;
} | null>;
export declare const emailEngagementInternals: {
    resetIndexesForTest(): void;
};
export declare function logEngagement(message: string, data: Record<string, unknown>): void;
export {};
//# sourceMappingURL=emailEngagement.d.ts.map