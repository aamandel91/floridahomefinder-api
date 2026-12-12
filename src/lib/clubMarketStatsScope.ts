/**
 * Geographic scope for a club's market dashboard.
 *
 * The boundary is authoritative, same as club listing search: named city and
 * neighborhood filters are dropped when a polygon exists, because Repliers
 * ANDs them with the polygon and MLS neighborhood names rarely match the
 * club's stored name. Without a polygon, the stored city / neighborhood /
 * area / zip filters are the scope. Returns null when the club has neither,
 * so a stats query is never run unscoped.
 */
import { effectiveClubBoundary, toRepliersMapParam } from './clubBoundary.js'
import { correctedNeighborhoods } from './clubListingCorrections.js'

export interface ClubMarketStatsScope {
  map?: string
  city?: string[]
  neighborhood?: string[]
  area?: string[]
  zip?: string[]
}

function names(value: string[] | null | undefined): string[] | undefined {
  const kept = value?.map((name) => name.trim()).filter(Boolean)
  return kept?.length ? kept : undefined
}

export function clubMarketStatsScope(club: {
  slug?: string | null
  boundary?: unknown
  repliersFilters?: {
    map?: unknown
    city?: string[] | null
    neighborhood?: string[] | null
    area?: string[] | null
    zip?: string[] | null
  } | null
}): ClubMarketStatsScope | null {
  const map = toRepliersMapParam(effectiveClubBoundary(club))
  if (map) return { map }

  const filters = club.repliersFilters
  const city = names(filters?.city)
  const neighborhood = correctedNeighborhoods(club.slug ?? '', filters?.neighborhood)
  const area = names(filters?.area)
  const zip = names(filters?.zip)
  if (!city && !neighborhood && !area && !zip) return null

  return {
    ...(city ? { city } : {}),
    ...(neighborhood ? { neighborhood } : {}),
    ...(area ? { area } : {}),
    ...(zip ? { zip } : {}),
  }
}
