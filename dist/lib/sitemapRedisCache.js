/**
 * Fixed-key Redis cache for pre-built listing sitemap rows (SEO 2.3).
 * Separate from hashed search-result keys in listingsRedisCache.ts.
 */
import { getRedisClient } from '../providers/redis.js';
const TTL_S = 36 * 60 * 60; // 36h — survives missed cron + stale-while-serve
export const SITEMAP_ES_CURRENT_KEY = 'sitemap:es:current';
export async function getSitemapEsMeta() {
    const redis = getRedisClient();
    if (!redis)
        return null;
    try {
        return (await redis.get(SITEMAP_ES_CURRENT_KEY)) ?? null;
    }
    catch {
        return null;
    }
}
export async function setSitemapEsMeta(meta) {
    const redis = getRedisClient();
    if (!redis)
        return;
    await redis.set(SITEMAP_ES_CURRENT_KEY, meta, { ex: TTL_S });
}
export function sitemapEsChunkKey(generationId, chunk) {
    return `sitemap:es:${generationId}:chunk:${chunk}`;
}
export async function setSitemapEsChunk(generationId, chunk, rows) {
    const redis = getRedisClient();
    if (!redis)
        return;
    await redis.set(sitemapEsChunkKey(generationId, chunk), rows, { ex: TTL_S });
}
export async function getSitemapEsChunk(generationId, chunk) {
    const redis = getRedisClient();
    if (!redis)
        return null;
    try {
        const val = await redis.get(sitemapEsChunkKey(generationId, chunk));
        return val ?? null;
    }
    catch {
        return null;
    }
}
/**
 * Delete all chunk keys for a previous generation so stale data
 * does not accumulate in Redis and exhaust plan limits.
 */
export async function deleteSitemapEsChunks(generationId, chunkCount) {
    const redis = getRedisClient();
    if (!redis)
        return;
    const keys = Array.from({ length: chunkCount }, (_, i) => sitemapEsChunkKey(generationId, i + 1));
    if (!keys.length)
        return;
    try {
        await redis.del(...keys);
    }
    catch {
        // Non-fatal — old keys will expire on their own TTL
    }
}
//# sourceMappingURL=sitemapRedisCache.js.map