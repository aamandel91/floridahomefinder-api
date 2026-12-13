/**
 * Turns a lead's browsing into saved-search filters ("Homes picked for you").
 * Pure functions only, so the scoring is easy to test and to change.
 *
 * Each listing view adds weight to its price, beds, baths, home type, city
 * and waterfront. A favorite counts 3x. Weight halves every HALF_LIFE_DAYS,
 * so the search follows the buyer as their taste moves. City, neighborhood
 * and niche page views add (smaller) weight to a city the lead has also
 * viewed homes in and, for niches like "waterfront" or "condos", to the
 * matching feature.
 */

export const HALF_LIFE_DAYS = 14
export const LOOKBACK_DAYS = 90
/** Distinct homes a lead must have viewed before we build a search. */
export const MIN_LISTINGS = 3
const FAVORITE_BOOST = 3
const AREA_PAGE_WEIGHT = 0.5
const MAX_CITIES = 3
const CITY_COVERAGE = 0.75
const TYPE_SHARE = 0.7
const WATERFRONT_SHARE = 0.6

export type BrowseRow = {
  kind: 'listing' | 'area'
  key: string
  count: number
  lastAt: Date
  price?: number
  beds?: number
  baths?: number
  homeType?: string
  waterfront?: boolean
  city?: string
  neighborhood?: string
  niche?: string
}

export type AutoSearchFilters = Record<string, unknown> & {
  listingStatus: 'active'
  city: string[]
  minPrice?: number
  maxPrice?: number
  minBeds?: number
  minBaths?: number
  listingType?: 'condo' | 'allListings'
  waterfront?: 'Y'
}

export function decay(ageDays: number): number {
  return Math.pow(0.5, Math.max(0, ageDays) / HALF_LIFE_DAYS)
}

/** Weighted percentile (p in 0..1) of value/weight pairs. */
export function weightedPercentile(pairs: Array<[number, number]>, p: number): number | undefined {
  const sorted = pairs.filter(([v, w]) => Number.isFinite(v) && w > 0).sort((a, b) => a[0] - b[0])
  const total = sorted.reduce((s, [, w]) => s + w, 0)
  if (!total) return undefined
  let acc = 0
  for (const [v, w] of sorted) {
    acc += w
    if (acc / total >= p) return v
  }
  return sorted[sorted.length - 1]![0]
}

function priceStep(n: number): number {
  if (n < 1_000_000) return 25_000
  if (n < 3_000_000) return 50_000
  return 100_000
}

/** Round prices to coarse steps so small shifts don't rewrite the search. */
export function roundPriceDown(n: number): number {
  const step = priceStep(n)
  return Math.max(step, Math.floor(n / step) * step)
}
export function roundPriceUp(n: number): number {
  const step = priceStep(n)
  return Math.ceil(n / step) * step
}

/** Niche page slug → feature hints. */
export function nicheHints(niche: string | undefined): { homeType?: string; waterfront?: boolean } {
  const s = (niche || '').toLowerCase()
  if (!s) return {}
  const out: { homeType?: string; waterfront?: boolean } = {}
  if (s.includes('waterfront') || s.includes('ocean') || s.includes('intracoastal')) out.waterfront = true
  if (s.includes('condo')) out.homeType = 'condo'
  else if (s.includes('single-family') || s.includes('house')) out.homeType = 'house'
  return out
}

/** "Port St. Lucie" and "port-st-lucie" (from a page URL) share one key. */
function cityKey(city: string): string {
  return city.toLowerCase().replace(/[^a-z0-9]/g, '')
}

export function buildAutoSearchFilters(
  rows: BrowseRow[],
  favoriteMls: Set<string>,
  now = new Date(),
): AutoSearchFilters | null {
  const listings = new Map<string, number>()
  const price: Array<[number, number]> = []
  const beds: Array<[number, number]> = []
  const baths: Array<[number, number]> = []
  const cityWeight = new Map<string, number>()
  const cityName = new Map<string, string>()
  const areaCityWeight = new Map<string, number>()
  const typeWeight = new Map<string, number>()
  let typeTotal = 0
  let waterWeight = 0
  let waterTotal = 0

  for (const r of rows) {
    if (r.kind === 'area' && (r.niche || '').toLowerCase().includes('rent')) continue
    const ageDays = (now.getTime() - new Date(r.lastAt).getTime()) / 86_400_000
    if (ageDays > LOOKBACK_DAYS) continue
    const count = Math.max(1, r.count || 1)

    if (r.kind === 'listing') {
      const w = count * decay(ageDays) * (favoriteMls.has(r.key) ? FAVORITE_BOOST : 1)
      listings.set(r.key, (listings.get(r.key) || 0) + w)
      if (r.price && r.price > 0) price.push([r.price, w])
      if (r.beds != null && r.beds >= 0) beds.push([r.beds, w])
      if (r.baths != null && r.baths >= 0) baths.push([r.baths, w])
      if (r.city) {
        const c = cityKey(r.city)
        cityWeight.set(c, (cityWeight.get(c) || 0) + w)
        if (!cityName.has(c)) cityName.set(c, r.city.trim().replace(/\s+/g, ' '))
      }
      if (r.homeType) {
        typeWeight.set(r.homeType, (typeWeight.get(r.homeType) || 0) + w)
        typeTotal += w
      }
      if (r.waterfront != null) {
        waterTotal += w
        if (r.waterfront) waterWeight += w
      }
    } else {
      const w = count * decay(ageDays) * AREA_PAGE_WEIGHT
      if (r.city) {
        const c = cityKey(r.city)
        areaCityWeight.set(c, (areaCityWeight.get(c) || 0) + w)
      }
      const hints = nicheHints(r.niche)
      if (hints.homeType) {
        typeWeight.set(hints.homeType, (typeWeight.get(hints.homeType) || 0) + w)
        typeTotal += w
      }
      if (hints.waterfront) {
        waterTotal += w
        waterWeight += w
      }
    }
  }

  if (listings.size < MIN_LISTINGS) return null

  // Area pages only boost cities the lead also viewed homes in, so every
  // city in the search uses the MLS spelling from a real listing.
  for (const [c, w] of areaCityWeight) {
    if (cityWeight.has(c)) cityWeight.set(c, cityWeight.get(c)! + w)
  }

  // Cities: strongest first, until they cover most of the interest (max 3).
  const cities = [...cityWeight.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
  const cityTotal = cities.reduce((s, [, w]) => s + w, 0)
  const chosen: string[] = []
  let covered = 0
  for (const [c, w] of cities) {
    if (chosen.length >= MAX_CITIES) break
    chosen.push(cityName.get(c)!)
    covered += w
    if (covered / cityTotal >= CITY_COVERAGE) break
  }
  if (!chosen.length) return null

  const filters: AutoSearchFilters = { listingStatus: 'active', city: chosen.sort() }

  const p10 = weightedPercentile(price, 0.1)
  const p90 = weightedPercentile(price, 0.9)
  if (p10 && p90) {
    filters.minPrice = roundPriceDown(p10 * 0.9)
    filters.maxPrice = roundPriceUp(p90 * 1.1)
  }

  // Lower 20th percentile, so the search keeps most homes they looked at.
  const b = weightedPercentile(beds, 0.2)
  if (b != null && Math.floor(b) >= 1) filters.minBeds = Math.floor(b)
  const ba = weightedPercentile(baths, 0.2)
  if (ba != null && Math.floor(ba) >= 1) filters.minBaths = Math.floor(ba)

  if (typeTotal > 0) {
    const condo = (typeWeight.get('condo') || 0) / typeTotal
    const house = (typeWeight.get('house') || 0) / typeTotal
    if (condo >= TYPE_SHARE) filters.listingType = 'condo'
    else if (house < TYPE_SHARE) filters.listingType = 'allListings'
    // house-heavy: leave unset (the site's default is houses)
  }

  if (waterTotal > 0 && waterWeight / waterTotal >= WATERFRONT_SHARE) filters.waterfront = 'Y'

  return filters
}

/** One line for agents, e.g. "Boca Raton, Delray Beach · $550,000–$700,000 · 3+ beds · waterfront". */
export function describeAutoSearch(f: AutoSearchFilters): string {
  const parts: string[] = [f.city.join(', ')]
  if (f.minPrice || f.maxPrice) {
    const fmt = (n?: number) => (n ? `$${n.toLocaleString('en-US')}` : '')
    parts.push(`${fmt(f.minPrice) || 'Any'}–${fmt(f.maxPrice) || 'Any'}`)
  }
  if (f.minBeds) parts.push(`${f.minBeds}+ beds`)
  if (f.minBaths) parts.push(`${f.minBaths}+ baths`)
  if (f.listingType === 'condo') parts.push('condos')
  if (f.listingType === 'allListings') parts.push('houses and condos')
  if (f.waterfront === 'Y') parts.push('waterfront')
  return parts.join(' · ')
}
