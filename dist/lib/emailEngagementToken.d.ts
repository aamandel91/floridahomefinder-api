/**
 * Stateless lead-engagement tokens for alert emails (listing digests, CRM
 * batch drips, welcome emails, listing alerts).
 *
 * Every listing link in those emails carries `?utm_medium=email&le=<token>`,
 * and every HTML body carries a 1px open pixel. The token binds the recipient
 * email (+ MLS number for clicks) so when the lead lands we know exactly who
 * they are — no login required — and can fire the SureSend event and
 * ssIdentify the pixel. HMAC-signed, no Mongo writes at send time (digests
 * go to hundreds of recipients × dozens of listings).
 *
 * Format: v1.<base64url(json payload)>.<base64url(HMAC-SHA256(secret, "<purpose>.<b64>"))>
 * (three dot-separated segments)
 * Signing covers the purpose so an open-pixel token can never be replayed as
 * a click token (and vice versa).
 */
export type EngagementPurpose = 'click' | 'open';
export interface EngagementTokenPayload {
    email: string;
    mlsNumber?: string;
    campaign?: string;
    /** Epoch seconds. */
    exp: number;
}
export declare const ENGAGEMENT_TOKEN_TTL_DAYS = 45;
export declare function signEngagementToken(input: {
    email: string;
    purpose: EngagementPurpose;
    mlsNumber?: string;
    campaign?: string;
    ttlDays?: number;
}): string;
export declare function verifyEngagementToken(token: string, purpose: EngagementPurpose): EngagementTokenPayload | null;
//# sourceMappingURL=emailEngagementToken.d.ts.map