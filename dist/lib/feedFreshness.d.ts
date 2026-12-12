export declare const FEED_MAX_AGE_HOURS = 12;
export type FeedFreshness = {
    lastUpdated: string;
    ageHours: number;
    stale: boolean;
    maxAgeHours: number;
};
export type FeedStatusFailure = {
    stale: true;
    maxAgeHours: number;
    message: string;
};
/**
 * The feed's own timestamp is each board's newest listing `timestamps.idxUpdated`
 * — the same value MLS "Data last updated" disclosures render. A missing board
 * stamp fails closed. When several boards are configured, the oldest stamp is
 * the one that must still be inside the refresh window.
 */
export declare function selectFeedLastUpdated(stamps: Array<string | null | undefined>): string | null;
export declare function evaluateFeedStatus(stamps: Array<string | null | undefined>, now?: Date): FeedFreshness | FeedStatusFailure;
export declare function checkFeedFreshness(lastUpdated: string, now?: Date, maxAgeHours?: number): FeedFreshness;
//# sourceMappingURL=feedFreshness.d.ts.map