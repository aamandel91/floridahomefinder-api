/**
 * Sold-listing utilities + inquiry pagination helpers.
 *
 * The sold advertising gate was removed (Sep 2026): MLS rules permit showing
 * sold listings and sold prices to all visitors, signed-in or not. We never
 * claim we sold a home another broker sold — that is enforced elsewhere
 * (copy / attribution), not by hiding competitor solds.
 *
 * What remains:
 *   - isSoldListing / isOwnListing — status + brokerage detection
 *   - Inquiry pagination caps (MLS Rule 21.19) — still apply to sold searches
 *   - Passthrough stubs kept so call sites compile during the unwind
 */
export declare const SOLD_INQUIRY_MAX_RESULTS = 500;
export declare const CURRENT_INQUIRY_MAX_RESULTS = 2500;
/** @deprecated Gate removed — magic values unused. Kept for test/import stability. */
export declare const SOLD_SCRUB_STRING = "!scrubbed!";
export declare const SOLD_SCRUB_NUMBER = 0;
export declare const SOLD_SCRUB_DATE = "1900-06-21T01:39:00.000Z";
type AgentLike = {
    agentId?: string | number | null;
};
type ListingLike = {
    status?: string;
    standardStatus?: string;
    lastStatus?: string;
    soldPrice?: unknown;
    soldDate?: unknown;
    listPrice?: unknown;
    images?: unknown;
    imagesScore?: unknown;
    photoCount?: unknown;
    address?: Record<string, unknown> | null;
    map?: Record<string, unknown> | null;
    agents?: AgentLike[] | null;
    office?: {
        brokerageName?: string;
    } | null;
    comparables?: ListingLike[] | null;
    history?: ListingLike[] | null;
    soldRequiresRegistration?: boolean;
    soldOwnershipRestricted?: boolean;
    [key: string]: unknown;
};
/**
 * Agent IDs that identify "our" side of a transaction.
 * Configure via OWN_LISTING_AGENT_IDS (comma-separated) and/or REPLIERS_AGENT_ID.
 */
export declare function getOwnAgentIds(): Set<string>;
/** Test helper — clears the memoized allowlist. */
export declare function resetOwnAgentIdsCache(): void;
export declare function isRegisteredForSold(user: Record<string, unknown> | null | undefined): boolean;
export declare function isSoldListing(listing: ListingLike | null | undefined): boolean;
export declare function isOwnListing(listing: ListingLike | null | undefined): boolean;
/** @deprecated Gate removed — returns listing unchanged. */
export declare function stripSoldAdvertising<T extends ListingLike>(listing: T): T;
/** @deprecated Gate removed — returns listing unchanged. */
export declare function stripSoldPrice<T extends ListingLike>(listing: T): T;
/** @deprecated Gate removed — returns item unchanged. */
export declare function applySoldPriceGateToHistory<T extends ListingLike>(item: T, _registered: boolean): T;
/** @deprecated Gate removed — returns listing unchanged. */
export declare function applySoldGateToListing<T extends ListingLike>(listing: T, _registered: boolean): T;
export declare function isSoldSearchQuery(params: {
    standardStatus?: string | string[];
    status?: string | string[];
    lastStatus?: string | string[];
    sortBy?: string;
    minSoldDate?: unknown;
    maxSoldDate?: unknown;
    minClosedDate?: unknown;
    maxClosedDate?: unknown;
}): boolean;
/**
 * Clamp a sold search so pageNum × pageSize never exceeds 500 results total.
 * Returns null when the requested page is entirely past the cap (caller → 400).
 */
export declare function clampSoldInquiryPagination(params: {
    pageNum?: number;
    resultsPerPage?: number;
}): {
    pageNum: number;
    resultsPerPage: number;
} | null;
export declare function getInquiryMaxResults(params: Parameters<typeof isSoldSearchQuery>[0]): number;
/** Clamp any listing inquiry to the MLS total-result limit. */
export declare function clampInquiryPagination(params: {
    pageNum?: number;
    resultsPerPage?: number;
}, maxResults: number): {
    pageNum: number;
    resultsPerPage: number;
} | null;
export declare function capInquiryResponse<T extends {
    count?: number;
    numPages?: number;
    pageSize?: number;
}>(result: T, maxResults: number): T;
/**
 * Formerly dropped another participant's sold cards for guests.
 * Gate removed — all sold listings pass through.
 */
export declare function filterGuestSoldListings<T extends ListingLike>(listings: T[] | null | undefined, _registered: boolean): {
    listings: T[];
    soldRequiresRegistration: boolean;
    removed: number;
};
export {};
//# sourceMappingURL=soldGate.d.ts.map