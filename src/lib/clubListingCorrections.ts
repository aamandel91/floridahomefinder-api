/**
 * Listing-scope corrections for published clubs whose stored filters are
 * incomplete. Applied at request time so a page does not wait on an admin edit.
 *
 * Neighborhood arrays are OR'd by Repliers. Names here are the raw MLS
 * spellings, merged with whatever the club already stores.
 *
 * A boundary still wins over these names in search (Repliers ANDs a polygon
 * with neighborhood, which drops parcels filed under a variant). The names
 * are the scope only when the club has no polygon — that is the PGA National
 * case, where city-only was returning all of Palm Beach Gardens.
 */

const EXTRA_NEIGHBORHOODS: Record<string, string[]> = {
  'bocaire-country-club': [
    'Bocaire Country Club',
    'Bocaire Golf Club',
    'Bocaire Golf Club 1',
    'Bocaire Golf Club 2',
    'Bocaire Golf Club 3',
    'Bocaire Golf Club No 2',
    'Bocaire Golf Club No 7 Pud',
  ],
  'frenchmans-reserve': [
    'Frenchmans Reserve',
    'Frenchmans Reserve Pcd A',
    'Frenchmans Reserve Pcd B',
    'Frenchmans Reserve Pcd D',
    'Frenchmans Reserve Pcd E',
    'Frenchmans Reserve Pcd F',
    'Frenchmans Reserve Pcd G',
    'Frenchmans Reserve Pod C',
    'Pod C',
  ],
  'pga-national': [
    'PGA NATIONAL GOLF CLUB ESTATES 1',
    'PGA RESORT COMMUNITY 3',
    'PGA RESORT COMMUNITY 4',
    'PGA RESORT COMMUNITY OF EAGLETON',
    'PGA RESORT COMMUNITY OF EAGLETON ESTATES',
    'PGA RESORT COMMUNITY OF HEATHER RUN',
    'PGA PATIO HOMES',
    'Glengary - PGA National',
    'Glenwood at PGA National',
    'PGA National - Resort Villas',
    'BARCLAY CLUB AT PGA NATL',
  ],
}

/**
 * Communities the BallenIsles polygon currently swallows. Dropped after the
 * Repliers fetch so the hero count and median are not pulled down by condos
 * outside the gates when the include polygon is still loose.
 */
const EXCLUDE_ZIPS: Record<string, string[]> = {}

const EXCLUDE_NEIGHBORHOODS: Record<string, RegExp[]> = {
  'admirals-cove': [/moores\s*landing/i],
  'ballenisles-country-club': [
    /\btamberlane\b/i,
    /\blongwood\b/i,
    /palm bay club/i,
    /woodland lakes/i,
    /pga national/i,
    /avenue of the pga/i,
  ],
}

export function correctedNeighborhoods(
  slug: string,
  existing: string[] | null | undefined,
): string[] | undefined {
  const extras = EXTRA_NEIGHBORHOODS[slug] ?? []
  const seen = new Set<string>()
  const out: string[] = []
  for (const name of [...(existing ?? []), ...extras]) {
    const trimmed = name.trim()
    if (!trimmed) continue
    const key = trimmed.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(trimmed)
  }
  return out.length ? out : undefined
}

export function withCorrectedNeighborhoods<T extends { neighborhood?: string[] | null }>(
  slug: string,
  filters: T,
): T {
  const neighborhood = correctedNeighborhoods(slug, filters.neighborhood)
  if (!neighborhood) return filters
  return { ...filters, neighborhood }
}

export function excludeNeighborhoodPatterns(slug: string): RegExp[] {
  return EXCLUDE_NEIGHBORHOODS[slug] ?? []
}

export function excludeZips(slug: string): string[] {
  return EXCLUDE_ZIPS[slug] ?? []
}

export function neighborhoodIsExcluded(slug: string, neighborhood: string | null | undefined): boolean {
  const name = neighborhood?.trim()
  if (!name) return false
  return excludeNeighborhoodPatterns(slug).some((pattern) => pattern.test(name))
}
