/**
 * Pure sitemap row helpers: canonical path, slug dedupe, and dense paging.
 *
 * Repliers applies pageNum before we see a listing, and caps each page at
 * 100 rows. Callers must page at that size. Filters that still run afterward
 * are applied here, then kept rows are deduped and packed into sitemap pages.
 *
 * Paging is over a stable sort key, not the Repliers stream order: the
 * upstream `createdOnAsc` sort has bulk-import ties and no unique tiebreaker,
 * so offset pages can reorder between requests and emit a slug twice (or
 * skip it). Deduped rows are therefore sorted by (canonical path, mlsNumber)
 * — path is unique after dedupe, mlsNumber breaks any remaining tie — and
 * sitemap pages are slices of that one sorted list.
 */
export type ListingSitemapRow = {
    mlsNumber: string;
    updatedOn: string | null;
    images: string[];
    hideAddress: boolean;
    address: {
        streetNumber?: string;
        streetDirectionPrefix?: string;
        streetDirection?: string;
        streetName?: string;
        streetSuffix?: string;
        unitNumber?: string;
        city?: string;
        state?: string;
        zip?: string;
    };
};
/** Higher is a better public listing for a shared address slug. */
export type RankedSitemapRow = {
    row: ListingSitemapRow;
    path: string;
    /** 2 = Active, 1 = Coming Soon, 0 = anything else. */
    activeScore: number;
    updatedAt: number;
};
export declare function sitemapActiveScore(listing: {
    standardStatus?: unknown;
    status?: unknown;
}): number;
/**
 * Same address slug as the frontend `generateStaticPropertyUrl`.
 * Hidden-address listings have no sitemap path: their legacy
 * `/listing/<mlsNumber>` URL redirects to `/property/<mlsNumber>`, which is
 * noindex, so they are excluded from the sitemap entirely.
 */
export declare function listingSitemapPath(row: ListingSitemapRow): string | null;
/**
 * One row per canonical path. An Active listing replaces a Coming Soon (or
 * older) row that already occupies that path, in the original slot, so the
 * same URL cannot land on two sitemap pages.
 */
export declare function dedupeSitemapRows(items: RankedSitemapRow[]): ListingSitemapRow[];
/**
 * Stable sort key for sitemap paging: canonical path, then mlsNumber.
 * Codepoint comparison (not localeCompare) so the order is identical on
 * every process and machine.
 */
export declare function compareSitemapRowsStable(a: ListingSitemapRow, b: ListingSitemapRow): number;
/** New array sorted by the stable key, regardless of upstream fetch order. */
export declare function sortSitemapRowsStable(rows: ListingSitemapRow[]): ListingSitemapRow[];
/**
 * Read every Repliers page of every segment, then dedupe. `pageSize` is the
 * Repliers page size (and the sitemap page size). Segment counts must already
 * use the same filters as `fetchPage`, otherwise this walks the unfiltered set.
 */
export declare function collectSitemapRows(segments: Array<{
    count: number;
}>, pageSize: number, fetchPage: (segmentIndex: number, pageNum: number) => Promise<RankedSitemapRow[]>, concurrency?: number): Promise<ListingSitemapRow[]>;
//# sourceMappingURL=listingSitemapRows.d.ts.map