import { allSubTypes, buildSubTypeFilters } from '../config/subTypes.js'
import { tenant } from '../config/tenant.config.js'

const LUXURY_SLUG = 'luxury-homes'
const LUXURY_MIN = 2_000_000

const PRICE_BOUNDS: Record<string, { minPrice?: number; maxPrice?: number }> = {
  'under-300k': { maxPrice: 300_000 },
  'under-500k': { maxPrice: 500_000 },
  'under-750k': { maxPrice: 750_000 },
  'under-1-million': { maxPrice: 1_000_000 },
  'over-1-million': { minPrice: 1_000_000 },
}

export const CLUB_PRICE_FILTER_SLUGS = Object.keys(PRICE_BOUNDS)

export function clubFilterTypeSlugs(): string[] {
  const scoped = tenant.siteScope.subTypes.filter((s) => s !== 'luxury')
  return [...scoped, LUXURY_SLUG]
}

export function clubPathFiltersToRepliers(extra: {
  filterType?: string
  filterPrice?: string
}): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  if (extra.filterType === LUXURY_SLUG) {
    out.minPrice = LUXURY_MIN
  } else if (extra.filterType) {
    const st = allSubTypes.find((s) => s.slug === extra.filterType)
    if (st) Object.assign(out, buildSubTypeFilters(st))
  }
  if (extra.filterPrice && PRICE_BOUNDS[extra.filterPrice]) {
    const b = PRICE_BOUNDS[extra.filterPrice]
    if (b.minPrice != null) out.minPrice = b.minPrice
    if (b.maxPrice != null) out.maxPrice = b.maxPrice
  }
  return out
}