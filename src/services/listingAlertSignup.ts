/**
 * The sign-up popup's "listing alert" offer (A/B variant "listing"): after a
 * buyer signs up from a home, save an instant new-listing search for homes
 * like it (same city and type, price within 20%). The home itself is saved
 * by the site's normal favorite call, which feeds saved-home alerts.
 */
import { RplStatus } from '../types/repliers.js'
import type { RplListingsSearchDto } from '../validate/listings.js'
import { roundPriceDown, roundPriceUp, STYLES } from './autoSearchProfile.js'

const PRICE_BAND = 0.2

/** Search filters for "homes like this one". Pure; exported for tests. */
export function listingAlertFilters(listing: Record<string, unknown>): {
  name: string
  filters: Record<string, unknown>
} | null {
  const address = (listing['address'] || {}) as Record<string, unknown>
  const city = typeof address['city'] === 'string' ? address['city'].trim() : ''
  if (!city) return null
  const filters: Record<string, unknown> = { listingStatus: 'active', city: [city] }
  const price = Number(listing['listPrice'])
  if (Number.isFinite(price) && price > 0) {
    filters['minPrice'] = roundPriceDown(price * (1 - PRICE_BAND))
    filters['maxPrice'] = roundPriceUp(price * (1 + PRICE_BAND))
  }
  const style = String(((listing['details'] || {}) as Record<string, unknown>)['style'] || '')
  const group = Object.values(STYLES).find((styles) => styles.includes(style))
  if (group) filters['style'] = [...group]
  return { name: `New homes in ${city} like the one you saved`, filters }
}

export async function fetchListing(
  search: (q: RplListingsSearchDto) => Promise<unknown>,
  mlsNumber: string,
): Promise<Record<string, unknown> | null> {
  const result = (await search({
    mlsNumber: [mlsNumber],
    status: [RplStatus.A, RplStatus.U],
    resultsPerPage: 1,
    listings: true,
  } as RplListingsSearchDto)) as { listings?: Record<string, unknown>[] }
  return result.listings?.[0] ?? null
}
