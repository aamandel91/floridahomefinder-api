import { type LeadActivity } from './leadActivity.js';
/**
 * Repeat-view alert (Ruuster `viewsToday` parity).
 *
 * Every logged-in property view flows through POST /api/auth/site-search-history
 * which calls `recordListingView`. Views are appended to the shared
 * `lead_view_events` log (services/viewEvents.ts) and counted per lead, per
 * listing, per day (America/New_York). The moment a lead views the same home
 * for the 3rd time in one day we tag them `Hot Lead: Repeat Viewer` and drop
 * a note with the listing on their SureSend timeline. Fires exactly once per
 * listing per day — only the request that lands the 3rd view sees count === 3.
 *
 * No SureSend *event* is sent here on purpose: the pixel/server already send
 * a property_view for the visit itself — a second one would double count.
 * The tag + note are the alert.
 */
export declare const REPEAT_VIEW_THRESHOLD = 3;
/** YYYY-MM-DD in America/New_York — exported for tests. */
export declare function dayKeyET(date?: Date): string;
/** True only on the exact crossing — exported for tests. */
export declare function thresholdReached(count: number): boolean;
/** Pure activity builder — exported for tests. */
export declare function buildRepeatViewActivity(input: {
    email: string;
    mlsNumber: string;
    viewsToday: number;
    address?: string;
    price?: number;
}): LeadActivity;
/**
 * Store one logged-in property view and fire the alert at the threshold.
 * Never throws — call with `void` from the route.
 */
export declare function recordListingView(input: {
    userId: string;
    email: string;
    mlsNumber: string;
    label?: string;
    zip?: string;
    forRent?: boolean;
}): Promise<void>;
//# sourceMappingURL=repeatView.d.ts.map