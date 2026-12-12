/**
 * Published-club match for a listing.
 *
 * A club matches only when the point is inside its boundary, or the MLS
 * neighborhood exactly equals one of the club's `repliersFilters.neighborhood`
 * values or an admin subdivision-group raw spelling. Substring names
 * ("mizner", "polo") are not a match — they put another club's amenities on
 * the wrong homes.
 *
 * Mirrors `matchPublishedClub` in the frontend.
 */
export type ClubMatchCandidate = {
    name: string;
    boundary?: [number, number][][] | null;
    repliersFilters?: {
        neighborhood?: string[] | null;
    } | null;
    subdivisionRaws?: string[] | null;
    orderIndex?: number;
    tier?: number | null;
};
export type ClubMatchInput = {
    neighborhood?: string;
    city?: string;
    lat?: number;
    lng?: number;
};
export declare function pickMatchingClub<T extends ClubMatchCandidate>(clubs: readonly T[], opts: ClubMatchInput): T | null;
//# sourceMappingURL=clubMatch.d.ts.map