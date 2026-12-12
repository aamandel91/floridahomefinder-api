/**
 * Address-based listing deduplication.
 *
 * Repliers returns the same physical property from multiple MLS boards with
 * different mlsNumbers. This helper normalizes the address key so those
 * duplicates collapse to one row before display and counting.
 */
export interface DedupeOptions {
    /** Include unit number in the dedupe key (default true). */
    includeUnit?: boolean;
}
/**
 * Return a new array with duplicate physical addresses collapsed to the first
 * occurrence. Listings without a usable address are kept as-is.
 */
export declare function dedupeListingsByAddress<T>(listings: T[], opts?: DedupeOptions): T[];
//# sourceMappingURL=listingAddressDedup.d.ts.map