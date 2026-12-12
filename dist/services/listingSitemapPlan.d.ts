/**
 * Split the active listing inventory into Repliers queries that can actually
 * be paged.
 *
 * A single search stops returning rows once pageNum × resultsPerPage reaches
 * about 10,000 (and the public /listings/search route stops even earlier, at
 * the 2,500-result inquiry cap). The sitemap index was using the full count
 * (~99k) while child pages past that window came back empty.
 *
 * Each segment stays inside the window. Small cities (and zips) are packed
 * together so one sitemap page is still one Repliers request.
 */
export declare const REPLIERS_RESULT_WINDOW = 10000;
export type SegmentFilter = {
    boardId: number;
    /** Packed city names. Mutually exclusive with `city` in practice. */
    cities?: string[];
    /** Single city, set when a city was split by zip or price. */
    city?: string;
    zips?: string[];
    minPrice?: number;
    maxPrice?: number;
};
export type ListingSitemapSegment = SegmentFilter & {
    count: number;
};
export type AggregateBucket = {
    key: string;
    count: number;
};
/**
 * Largest count we will page inside one filter.
 * Stays strictly under Repliers' result window for the given page size.
 */
export declare function maxSegmentCount(pageSize: number, window?: number): number;
export declare function sitemapPageCount(segments: ListingSitemapSegment[], pageSize: number): number;
export declare function locateSitemapPage(segments: ListingSitemapSegment[], page: number, pageSize: number): {
    segment: ListingSitemapSegment;
    pageInSegment: number;
} | null;
/**
 * Greedy first-fit, largest buckets first, so groups stay deterministic and
 * never exceed `max`.
 */
export declare function packByCount<T extends {
    count: number;
}>(items: T[], max: number): T[][];
/**
 * Binary-split a segment on list price until each piece fits in the window.
 * A $1-wide band that is still too big is capped at the window (cannot be
 * paged further).
 */
export declare function splitSegmentByPrice(filter: SegmentFilter, count: number, countFn: (filter: SegmentFilter) => Promise<number>, max: number, depth?: number): Promise<ListingSitemapSegment[]>;
/**
 * Build pageable segments for every board.
 * `aggregate` / `count` use the same status and geography filters as the
 * page fetch so the plan matches the rows.
 */
export declare function partitionListingSitemap(args: {
    boardIds: number[];
    segmentMax: number;
    aggregate: (field: 'city' | 'zip', filter: SegmentFilter) => Promise<AggregateBucket[]>;
    count: (filter: SegmentFilter) => Promise<number>;
}): Promise<ListingSitemapSegment[]>;
//# sourceMappingURL=listingSitemapPlan.d.ts.map