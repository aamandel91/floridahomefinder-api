export declare function warmCityMarketStats(opts?: {
    limit?: number;
}): Promise<{
    warmed: number;
    errors: number;
    durationMs: number;
    results: Array<{
        slug: string;
        status: string;
        ms: number;
    }>;
}>;
//# sourceMappingURL=warmCityMarketStats.d.ts.map