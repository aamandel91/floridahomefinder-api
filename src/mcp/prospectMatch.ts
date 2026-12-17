/**
 * Pure matchers for area_prospects (unit tested in prospectMatch.test.ts).
 */
import { PRICE_TOLERANCE } from '../services/areaBuyers.js'

export type AreaAsk = {
  cities: string[]
  zips: string[]
  minPrice?: number
  maxPrice?: number
  minBeds?: number
}

type SearchLike = { filters?: Record<string, unknown> | null; name?: string }

function list(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => String(x).trim().toLowerCase()).filter(Boolean)
  if (typeof v === 'string' && v.trim()) return [v.trim().toLowerCase()]
  return []
}

function num(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v.replace(/[$,]/g, '')) : v
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined
}

/** Two price ranges overlap, with the buyer-count tolerance on the search side. */
export function pricesOverlap(
  askMin: number | undefined,
  askMax: number | undefined,
  searchMin: number | undefined,
  searchMax: number | undefined,
): boolean {
  const aMin = askMin ?? 0
  const aMax = askMax ?? Infinity
  const sMin = (searchMin ?? 0) * (1 - PRICE_TOLERANCE)
  const sMax = (searchMax ?? Infinity) * (1 + PRICE_TOLERANCE)
  return aMin <= sMax && sMin <= aMax
}

/** Why this saved search covers the asked area and price, or null. */
export function searchCoversArea(search: SearchLike, ask: AreaAsk): string | null {
  const f = (search.filters || {}) as Record<string, unknown>
  if (f['listingStatus'] === 'rent') return null
  const cities = list(f['city'])
  const zips = list(f['zip']).map((z) => z.slice(0, 5))
  const city = ask.cities.find((c) => cities.includes(c.toLowerCase()))
  const zip = ask.zips.find((z) => zips.includes(z.slice(0, 5)))
  if (!city && !zip) return null
  if (!pricesOverlap(ask.minPrice, ask.maxPrice, num(f['minPrice']), num(f['maxPrice']))) return null
  const beds = num(f['minBeds'])
  if (ask.minBeds && beds && beds > ask.minBeds + 1) return null
  const range = [num(f['minPrice']), num(f['maxPrice'])]
  const price =
    range[0] || range[1]
      ? ` ${range[0] ? `$${Math.round(range[0] / 1000)}K` : 'any'} to ${range[1] ? `$${Math.round(range[1] / 1000)}K` : 'any'}`
      : ''
  return `Saved search "${search.name ?? 'Search'}" (${city ?? zip}${price})`
}

/** Why this browsing profile fits the asked ZIPs and price, or null. */
export function browsingCoversArea(
  profile: { zipCounts: Map<string, number>; medianPrice?: number },
  ask: AreaAsk,
): string | null {
  const zip = ask.zips.map((z) => z.slice(0, 5)).find((z) => profile.zipCounts.has(z))
  if (!zip) return null
  const median = profile.medianPrice
  if ((ask.minPrice || ask.maxPrice) && !median) return null
  if (median && !pricesOverlap(ask.minPrice, ask.maxPrice, median, median)) return null
  return `Viewed ${profile.zipCounts.get(zip)} homes in ${zip}${median ? `, typically around $${Math.round(median / 1000)}K` : ''}`
}
