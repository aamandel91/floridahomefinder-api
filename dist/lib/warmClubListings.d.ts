export declare function warmClubListings(): Promise<{
    warmed: number;
    errors: number;
    durationMs: number;
    results: Array<{
        slug: string;
        status: string;
        ms: number;
    }>;
}>;
//# sourceMappingURL=warmClubListings.d.ts.map