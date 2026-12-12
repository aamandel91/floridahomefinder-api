declare const router: import("express-serve-static-core").Router;
type ClubListingsStatus = 'active' | 'rent' | 'sold';
/** Keep post-filter aligned with the requested listing status tab. */
export declare function isClubListingRow(listing: unknown, listingStatus: ClubListingsStatus): boolean;
export declare function buildRepliersParams(filters: Record<string, unknown>, overrides: {
    resultsPerPage: number;
    boundary?: [number, number][][];
}): Record<string, unknown>;
export default router;
//# sourceMappingURL=clubs.d.ts.map