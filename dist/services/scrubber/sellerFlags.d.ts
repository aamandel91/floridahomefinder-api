/**
 * Item 45 — seller-controlled MLS display flags (rules 20.2.3 / 20.2.8 / 21.6).
 *
 * Repliers `permissions.*` does not always mirror the RESO raw Y/N fields, so
 * we read both. Delayed Marketing may appear on the listing broker's own site;
 * internet-display opt-out and AVM suppression apply to every public IDX surface.
 */
export declare const SELLER_FLAG_RAW_FIELDS: readonly ["raw.DelayedMarketingYN", "raw.InternetEntireListingDisplayYN", "raw.InternetAddressDisplayYN", "raw.InternetAutomatedValuationDisplayYN"];
type FlagSource = {
    permissions?: {
        displayInternetEntireListing?: string;
        displayAddressOnInternet?: string;
        displayPublic?: string;
    } | null;
    raw?: Record<string, unknown> | null;
    mlsExtras?: Record<string, string> | null;
    estimate?: unknown;
    agents?: unknown;
    [key: string]: unknown;
};
/** Seller opted the listing out of all internet display (InternetEntireListingDisplayYN). */
export declare function isInternetDisplayOptedOut(listing: FlagSource | null | undefined): boolean;
/**
 * Coming Soon / DMEL — withhold from IDX except the listing broker's own site.
 */
export declare function isDelayedMarketingWithheld(listing: FlagSource | null | undefined, opts?: {
    allowOwn?: boolean;
}): boolean;
/** Seller asked that AVMs / automated estimates be hidden for this listing. */
export declare function isAvmSuppressed(listing: FlagSource | null | undefined): boolean;
/** True when the listing must not appear on this public IDX site. */
export declare function isIdxWithheld(listing: FlagSource | null | undefined): boolean;
/**
 * Sync permissions from RESO raw, strip AVM when suppressed.
 * Call while `raw` is still present (before scrubListingRaw drops it).
 */
export declare function applySellerFlagsToListing<T extends FlagSource>(listing: T): T;
/** Drop IDX-withheld rows from search / similar arrays (guests + public IDX). */
export declare function filterIdxWithheldListings<T extends FlagSource>(listings: T[]): T[];
export {};
//# sourceMappingURL=sellerFlags.d.ts.map