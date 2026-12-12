/**
 * Zillow-parity rule tags — every tag is backed by our own recorded site
 * data (lead_view_events / favorites / logins). No predictions, no guessing.
 *
 * Rule tags (30-day expiry, refreshed on retrigger):
 *   - "Reengaged Buyer"      view or favorite after ≥14 days quiet
 *   - "Specific Home Interest"  same listing ≥10 views in 7 days (+ note)
 *   - "Browsing New Area"    ≥3 listings in a never-before-viewed zip in 60d (+ note)
 * Action tags (persistent):
 *   - "Viewing Rentals"      any rental listing view
 *   (Requested Home Value / Requested Financing ride the TAG_MAP in
 *    suresend.ts — they fire on form submissions, not view data.)
 *
 * "Apply each tag once": lead_tag_states enforces one doc per (email, tag).
 * Retriggers while active refresh the expiry but never duplicate notes.
 */
export declare const TAG_REENGAGED_BUYER = "Reengaged Buyer";
export declare const TAG_SPECIFIC_HOME = "Specific Home Interest";
export declare const TAG_BROWSING_NEW_AREA = "Browsing New Area";
export declare const TAG_VIEWING_RENTALS = "Viewing Rentals";
export declare const REENGAGED_QUIET_DAYS = 14;
export declare const SPECIFIC_HOME_VIEW_THRESHOLD = 10;
export declare const SPECIFIC_HOME_WINDOW_DAYS = 7;
export declare const NEW_AREA_LISTING_THRESHOLD = 3;
export declare const NEW_AREA_WINDOW_DAYS = 60;
export declare const RULE_TAG_TTL_DAYS = 30;
/** Quiet for `quietDays` full days before `now`. Never-engaged ≠ reengaged. */
export declare function isReengagement(previousActivityAt: Date | null | undefined, now?: Date, quietDays?: number): boolean;
export declare function specificHomeReached(viewsInWindow: number, threshold?: number): boolean;
export declare function browsingNewAreaReached(distinctListingsInWindow: number, hadPriorViewsInZip: boolean, threshold?: number): boolean;
export declare function buildSpecificHomeNote(input: {
    where: string;
    mlsNumber: string;
    viewsInWindow: number;
    windowDays?: number;
}): {
    subject: string;
    body: string;
};
export declare function buildBrowsingNewAreaNote(input: {
    zip: string;
    distinctListings: number;
    windowDays?: number;
}): {
    subject: string;
    body: string;
};
export type ApplyTagResult = 'applied' | 'refreshed' | 'reapplied';
/**
 * Apply a tag to a lead exactly once. While the tag is active, re-triggers
 * only refresh the trigger time (+ expiry for rule tags) — no duplicate
 * notes. If the tag had already expired (sweep removed it or is about to),
 * it is applied again with a fresh note.
 */
export declare function applyLeadTagOnce(input: {
    email: string;
    userId?: string;
    tag: string;
    note?: {
        subject: string;
        body: string;
    };
    metadata?: Record<string, string | number | boolean>;
    /** Rule tags pass RULE_TAG_TTL_DAYS; action tags omit (persistent). */
    expiresInDays?: number;
}): Promise<ApplyTagResult>;
/**
 * Daily sweep: remove expired rule tags from SureSend and drop their state.
 * Removals go through the activity pipeline, so SureSend failures land on
 * the failed_leads retry queue like everything else.
 */
export declare function removeExpiredLeadTags(limit?: number): Promise<{
    scanned: number;
    removed: number;
}>;
/** Record on-site activity (login / view / favorite). Never throws. */
export declare function touchSiteUserActivity(userId: string): Promise<void>;
export declare function evaluateViewRules(input: {
    userId: string;
    email: string;
    mlsNumber: string;
    zip?: string;
    forRent?: boolean;
    label?: string;
    /** user.lastActivityAt read BEFORE this view. */
    previousActivityAt?: Date | null;
}): Promise<void>;
export declare function evaluateFavoriteRules(input: {
    userId: string;
    email: string;
    mlsNumber: string;
    /** user.lastActivityAt read BEFORE this favorite. */
    previousActivityAt?: Date | null;
}): Promise<void>;
//# sourceMappingURL=leadTags.d.ts.map