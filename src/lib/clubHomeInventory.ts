/**
 * Club pages show for-sale homes only: MLS `ResidentialProperty` and
 * `CondoProperty`. Commercial, land, and other classes are excluded from the
 * Repliers request and from post-filters so counts/stats match the grid.
 */
export const CLUB_MLS_HOME_CLASSES = ['ResidentialProperty', 'CondoProperty'] as const

/** Values accepted by Repliers `class` search param (maps to MLS home classes). */
export const CLUB_REPLIERS_HOME_CLASSES = ['residential', 'condo'] as const

const REPLIERS_CLASS_BY_MLS: Record<string, string> = {
  ResidentialProperty: 'residential',
  CondoProperty: 'condo',
  residential: 'residential',
  condo: 'condo',
}

export function isClubHomeListing(listing: unknown): boolean {
  const row = listing as { class?: string }
  const cls = String(row.class ?? '').trim()
  return (CLUB_MLS_HOME_CLASSES as readonly string[]).includes(cls)
}

function normalizeRepliersClasses(values: string[]): string[] {
  const allowed = new Set<string>(CLUB_REPLIERS_HOME_CLASSES)
  const out = new Set<string>()
  for (const raw of values) {
    const mapped = REPLIERS_CLASS_BY_MLS[raw] ?? raw
    if (allowed.has(mapped)) out.add(mapped)
  }
  return out.size ? [...out] : [...CLUB_REPLIERS_HOME_CLASSES]
}

/**
 * Repliers `class` filter for club sale inventory. Home-type UI may narrow
 * to houses (`residential`) or condos (`condo`) via `listingType`.
 */
export function clubSaleRepliersClasses(filters: Record<string, unknown>): string[] {
  const listingType = filters.listingType as string | undefined
  if (listingType === 'residential') return ['residential']
  if (listingType === 'condo') return ['condo']
  const explicit = filters.class as string[] | undefined
  if (explicit?.length) return normalizeRepliersClasses(explicit.map(String))
  return [...CLUB_REPLIERS_HOME_CLASSES]
}

/** Sale tabs: force residential + condo at the API. Rent leaves class untouched. */
export function withClubSaleHomeClassFilters<T extends Record<string, unknown>>(filters: T): T {
  if (filters.listingStatus === 'rent') return filters
  return {
    ...filters,
    class: clubSaleRepliersClasses(filters),
  }
}