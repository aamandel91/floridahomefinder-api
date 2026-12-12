/** ZIPs used by baseline PDP/club fixtures and dense club inventory. */
export declare const WARM_ZIP_CODES: readonly ["33021", "33067", "33433", "33486", "33496", "33431", "33498", "33327", "33316", "33441"];
/**
 * Pre-warms Redis search cache for active listing statistics scoped to ZIP.
 * Matches the four-stat / PDP market strip query shape (statistics-only).
 */
export declare function warmZipListingStats(): Promise<{
    warmed: number;
    errors: number;
    durationMs: number;
    results: Array<{
        zip: string;
        status: string;
        ms: number;
    }>;
}>;
//# sourceMappingURL=warmZipListingStats.d.ts.map