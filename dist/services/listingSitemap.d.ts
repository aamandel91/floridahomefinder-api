/**
 * Active-listing pages for /sitemap-listings.xml.
 *
 * Calls Repliers directly (not /listings/search) so the MLS inquiry cap of
 * 2,500 does not truncate the sitemap. Segments stay under the ~10,000
 * result window — see listingSitemapPlan.ts.
 *
 * Repliers ignores resultsPerPage above 100 (`pageSize` comes back 100 and
 * `pageNum` advances in those 100-row pages). Asking for 500 and then
 * stopping after ceil(count/500) pages walked only the first fifth of each
 * segment, so a "page of 500" held about 100 rows and the index still
 * advertised the full count.
 *
 * Sale, public-display, address-display, and street-number filters are in the
 * query. Hidden-address listings are excluded: their legacy
 * `/listing/<mlsNumber>` URL redirects to the noindex `/property/<mlsNumber>`.
 *
 * Paging is over a stable sort key (SEO-47): upstream `createdOnAsc` has
 * bulk-import ties with no unique tiebreaker, so slicing the Repliers stream
 * per sitemap page reordered ties between requests and emitted 11–19
 * duplicate slugs per run, while the per-process `emittedPaths` guard made
 * the winner depend on crawl order/instance. Instead the filtered inventory
 * is collected once (bounded concurrency, singleflight, cached with the
 * plan), deduped globally by address slug (the Active listing wins), sorted
 * by (canonical path, mlsNumber), and pages are slices of that list — so
 * pages cannot overlap, and under crawler load only the first request pays
 * the upstream walk while the rest serve from memory.
 */
import { RplType } from '../types/repliers.js';
import { type ListingSitemapRow } from './listingSitemapRows.js';
export type { ListingSitemapRow } from './listingSitemapRows.js';
export type ListingSitemapPage = {
    total: number;
    pages: number;
    entries: ListingSitemapRow[];
};
/** Test hook. The plan and stable inventory are cached in-process for 15 minutes. */
export declare function resetListingSitemapPlanCache(): void;
export declare function getListingSitemapPage(page: number, pageSize: number, boardIds: number[], metaOnly?: boolean, listingType?: RplType): Promise<ListingSitemapPage>;
//# sourceMappingURL=listingSitemap.d.ts.map