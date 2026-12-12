/**
 * SEO 2.3 — ES walk → Redis chunks for sitemap publish (no per-request ES).
 */
import { type SitemapEsMeta } from '../lib/sitemapRedisCache.js';
import type { ElasticsearchListingsService } from './elasticsearch/listings.js';
/** Frontend plan: ≤10k URLs per listings child sitemap file. */
export declare const SITEMAP_CHUNK_SIZE = 10000;
export type EsSitemapListingRow = {
    slug: string;
    updatedOn: string | null;
    images: string[];
};
export declare function refreshListingSitemapEsCache(es: ElasticsearchListingsService): Promise<SitemapEsMeta>;
//# sourceMappingURL=listingSitemapEs.d.ts.map