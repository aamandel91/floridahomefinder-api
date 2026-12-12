/**
 * SEO 2.3 — ES walk → Redis chunks for sitemap publish (no per-request ES).
 */

import { applyClubCommunityScope } from '../lib/clubCommunityScope.js'
import {
  deleteSitemapEsChunks,
  getSitemapEsMeta,
  setSitemapEsChunk,
  setSitemapEsMeta,
  type SitemapEsMeta,
} from '../lib/sitemapRedisCache.js'
import type { ElasticsearchListingsService } from './elasticsearch/listings.js'

/** Frontend plan: ≤10k URLs per listings child sitemap file. */
export const SITEMAP_CHUNK_SIZE = 10_000

export type EsSitemapListingRow = {
  slug: string
  updatedOn: string | null
  images: string[]
}

export async function refreshListingSitemapEsCache(
  es: ElasticsearchListingsService,
): Promise<SitemapEsMeta> {
  const scopeParams: Record<string, unknown> = {}
  await applyClubCommunityScope(scopeParams)
  const allowedNeighborhoods = scopeParams['neighborhood'] as string[] | undefined

  // Remember the old generation so we can clean it up after the new one is live.
  const previousMeta = await getSitemapEsMeta()

  const bySlug = new Map<string, EsSitemapListingRow>()
  await es.forEachSitemapRow((row) => {
    const prev = bySlug.get(row.slug)
    if (!prev || (row.updatedOn ?? '') > (prev.updatedOn ?? '')) {
      bySlug.set(row.slug, row)
    }
  }, allowedNeighborhoods)

  const rows = [...bySlug.values()].sort((a, b) => a.slug.localeCompare(b.slug))
  const generationId = new Date().toISOString().replace(/[:.]/g, '-')
  let chunk = 0
  for (let i = 0; i < rows.length; i += SITEMAP_CHUNK_SIZE) {
    chunk += 1
    await setSitemapEsChunk(generationId, chunk, rows.slice(i, i + SITEMAP_CHUNK_SIZE))
  }
  if (rows.length === 0) {
    chunk = 1
    await setSitemapEsChunk(generationId, 1, [])
  }

  const meta: SitemapEsMeta = {
    generationId,
    total: rows.length,
    chunkCount: Math.max(1, chunk),
    generatedAt: new Date().toISOString(),
  }

  // Atomically swap the pointer to the new generation, then delete old chunks.
  await setSitemapEsMeta(meta)
  if (previousMeta) {
    await deleteSitemapEsChunks(previousMeta.generationId, previousMeta.chunkCount)
  }

  return meta
}