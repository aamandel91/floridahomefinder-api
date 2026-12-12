/**
 * Fixed-key Redis cache for pre-built listing sitemap rows (SEO 2.3).
 * Separate from hashed search-result keys in listingsRedisCache.ts.
 */
export declare const SITEMAP_ES_CURRENT_KEY = "sitemap:es:current";
export type SitemapEsMeta = {
    generationId: string;
    total: number;
    chunkCount: number;
    generatedAt: string;
};
export declare function getSitemapEsMeta(): Promise<SitemapEsMeta | null>;
export declare function setSitemapEsMeta(meta: SitemapEsMeta): Promise<void>;
export declare function sitemapEsChunkKey(generationId: string, chunk: number): string;
export declare function setSitemapEsChunk(generationId: string, chunk: number, rows: unknown[]): Promise<void>;
export declare function getSitemapEsChunk<T>(generationId: string, chunk: number): Promise<T[] | null>;
/**
 * Delete all chunk keys for a previous generation so stale data
 * does not accumulate in Redis and exhaust plan limits.
 */
export declare function deleteSitemapEsChunks(generationId: string, chunkCount: number): Promise<void>;
//# sourceMappingURL=sitemapRedisCache.d.ts.map