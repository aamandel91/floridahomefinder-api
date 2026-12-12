export interface ClubMarketStatsScope {
    map?: string;
    city?: string[];
    neighborhood?: string[];
    area?: string[];
    zip?: string[];
}
export declare function clubMarketStatsScope(club: {
    slug?: string | null;
    boundary?: unknown;
    repliersFilters?: {
        map?: unknown;
        city?: string[] | null;
        neighborhood?: string[] | null;
        area?: string[] | null;
        zip?: string[] | null;
    } | null;
}): ClubMarketStatsScope | null;
//# sourceMappingURL=clubMarketStatsScope.d.ts.map