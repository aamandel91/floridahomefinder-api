/**
 * Listing-view event store (Zillow-parity foundation).
 *
 * Every logged-in property view is appended here with MLS, zip, sale/rental
 * flag and timestamp. All view-based rules (repeat views, Specific Home
 * Interest, Browsing New Area, Viewing Rentals) read from this one log.
 */
export declare const DAY_MS: number;
export declare function recordViewEvent(input: {
    userId: string;
    email: string;
    mlsNumber: string;
    zip?: string;
    forRent?: boolean;
    label?: string;
    viewedAt?: Date;
}): Promise<void>;
/** Views of one listing by one lead since `since` (inclusive). */
export declare function countViewsSince(input: {
    userId: string;
    mlsNumber: string;
    since: Date;
}): Promise<number>;
/** Views of one listing by one lead on one ET day. */
export declare function countViewsOnDay(input: {
    userId: string;
    mlsNumber: string;
    day: string;
}): Promise<number>;
/** Distinct listings a lead viewed in one zip since `since`. */
export declare function countDistinctListingsInZipSince(input: {
    userId: string;
    zip: string;
    since: Date;
}): Promise<number>;
/** True when the lead has any recorded view in this zip before `before`. */
export declare function hasViewsInZipBefore(input: {
    userId: string;
    zip: string;
    before: Date;
}): Promise<boolean>;
//# sourceMappingURL=viewEvents.d.ts.map