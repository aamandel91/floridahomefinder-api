/**
 * Fixed-key Redis cache for pre-built listing sitemap rows (SEO 2.3).
 * Separate from hashed search-result keys in listingsRedisCache.ts.
 */

import { getRedisClient } from '../providers/redis.js'

const TTL_S = 36 * 60 * 60 // 36h — survives missed cron + stale-while-serve

export const SITEMAP_ES_CURRENT_KEY = 'sitemap:es:current'

export type SitemapEsMeta = {
  generationId: string
  total: number
  chunkCount: number
  generatedAt: string
}

export async function getSitemapEsMeta(): Promise<SitemapEsMeta | null> {
  const redis = getRedisClient()
  if (!redis) return null
  try {
    return (await redis.get<SitemapEsMeta>(SITEMAP_ES_CURRENT_KEY)) ?? null
  } catch {
    return null
  }
}

export async function setSitemapEsMeta(meta: SitemapEsMeta): Promise<void> {
  const redis = getRedisClient()
  if (!redis) return
  await redis.set(SITEMAP_ES_CURRENT_KEY, meta, { ex: TTL_S })
}

export function sitemapEsChunkKey(generationId: string, chunk: number): string {
  return `sitemap:es:${generationId}:chunk:${chunk}`
}

export async function setSitemapEsChunk(
  generationId: string,
  chunk: number,
  rows: unknown[],
): Promise<void> {
  const redis = getRedisClient()
  if (!redis) return
  await redis.set(sitemapEsChunkKey(generationId, chunk), rows, { ex: TTL_S })
}

export async function getSitemapEsChunk<T>(
  generationId: string,
  chunk: number,
): Promise<T[] | null> {
  const redis = getRedisClient()
  if (!redis) return null
  try {
    const val = await redis.get<T[]>(sitemapEsChunkKey(generationId, chunk))
    return val ?? null
  } catch {
    return null
  }
}

/**
 * Delete all chunk keys for a previous generation so stale data
 * does not accumulate in Redis and exhaust plan limits.
 */
export async function deleteSitemapEsChunks(
  generationId: string,
  chunkCount: number,
): Promise<void> {
  const redis = getRedisClient()
  if (!redis) return
  const keys = Array.from({ length: chunkCount }, (_, i) =>
    sitemapEsChunkKey(generationId, i + 1),
  )
  if (!keys.length) return
  try {
    await redis.del(...keys)
  } catch {
    // Non-fatal — old keys will expire on their own TTL
  }
}