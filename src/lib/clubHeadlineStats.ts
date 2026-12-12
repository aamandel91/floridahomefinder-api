/**
 * Last in-club active inventory and median for a club.
 * Written when club listings are served. Read by the compare table and
 * search map when `clubSlug` is present. Never calls Repliers.
 */
export interface ClubHeadlineStats {
  activeCount: number
  medianListPrice: number | null
  avgDom?: number | null
  avgPricePerSqft?: number | null
}

const TTL_MS = 6 * 60 * 60 * 1000
const store = new Map<string, ClubHeadlineStats & { at: number }>()

export function rememberClubHeadline(slug: string, stats: ClubHeadlineStats): void {
  const key = slug.trim().toLowerCase()
  if (!key || !Number.isFinite(stats.activeCount)) return
  store.set(key, {
    activeCount: stats.activeCount,
    medianListPrice:
      stats.medianListPrice != null && Number.isFinite(stats.medianListPrice)
        ? stats.medianListPrice
        : null,
    avgDom:
      stats.avgDom != null && Number.isFinite(stats.avgDom) ? Math.round(stats.avgDom) : null,
    avgPricePerSqft:
      stats.avgPricePerSqft != null && Number.isFinite(stats.avgPricePerSqft)
        ? Math.round(stats.avgPricePerSqft)
        : null,
    at: Date.now(),
  })
}

export function readClubHeadline(slug: string): ClubHeadlineStats | null {
  const row = store.get(slug.trim().toLowerCase())
  if (!row) return null
  if (Date.now() - row.at > TTL_MS) {
    store.delete(slug.trim().toLowerCase())
    return null
  }
  return {
    activeCount: row.activeCount,
    medianListPrice: row.medianListPrice,
    avgDom: row.avgDom ?? null,
    avgPricePerSqft: row.avgPricePerSqft ?? null,
  }
}
