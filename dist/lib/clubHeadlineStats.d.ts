/**
 * Last in-club active inventory and median for a club.
 * Written when club listings are served. Read by the compare table and
 * search map when `clubSlug` is present. Never calls Repliers.
 */
export interface ClubHeadlineStats {
    activeCount: number;
    medianListPrice: number | null;
    avgDom?: number | null;
    avgPricePerSqft?: number | null;
}
export declare function rememberClubHeadline(slug: string, stats: ClubHeadlineStats): void;
export declare function readClubHeadline(slug: string): ClubHeadlineStats | null;
//# sourceMappingURL=clubHeadlineStats.d.ts.map