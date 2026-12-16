/**
 * "Buyers looking in your area" count for the home-value page
 * (Ruuster listing_prospects / area-interest parity, FHF's own data only).
 *
 * A site user counts once when either:
 * - an active for-sale saved search covers the home (city, zip or drawn
 *   polygon) and its price range overlaps the home's value ± PRICE_TOLERANCE, or
 * - they viewed 2+ for-sale listings in the home's zip in the last 60 days
 *   (with a price, sellerDemand in agentTools.ts also checks their typical price).
 *
 * Only a count leaves this module, and only when it is at least
 * MIN_PUBLIC_BUYERS, so a seller never sees a misleadingly small number
 * and no single lead can be singled out.
 */
import { SavedSearchModel, type ISavedSearch } from '../models/SavedSearch.js'
import { LeadViewEventModel } from '../models/LeadViewEvent.js'
import { pointInRing, type LngLat } from '../lib/clubBoundary.js'

export const MIN_PUBLIC_BUYERS = 3
/** One price band for every buyer match (saved searches and browsing), site and agent tool. Andy picks it. */
export const PRICE_TOLERANCE = 0.1
export const VIEW_LOOKBACK_DAYS = 60
export const MIN_ZIP_VIEWS = 2

export type AreaBuyersHome = {
  zip?: string
  city?: string
  lat?: number
  long?: number
  /** Estimated value or list price, in dollars. */
  price?: number
}

type SearchLike = Pick<ISavedSearch, 'filters' | 'polygons'>

function asList(v: unknown): string[] {
  if (Array.isArray(v)) return v.map((x) => String(x).trim().toLowerCase()).filter(Boolean)
  if (typeof v === 'string' && v.trim()) return [v.trim().toLowerCase()]
  return []
}

function asNumber(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v.replace(/[$,]/g, '')) : v
  return typeof n === 'number' && isFinite(n) && n > 0 ? n : undefined
}

/** Pure: does one saved search cover this home? Exported for tests. */
export function savedSearchFitsHome(search: SearchLike, home: AreaBuyersHome): boolean {
  const f = (search.filters || {}) as Record<string, unknown>
  if (f['listingStatus'] === 'rent') return false

  const zip = home.zip?.trim()
  const city = home.city?.trim().toLowerCase()
  const point: LngLat | null =
    home.lat != null && home.long != null ? [home.long, home.lat] : null
  const zones = search.polygons || []
  const includes = zones.filter((z) => z.type === 'include')
  const inExclude = point
    ? zones.some((z) => z.type === 'exclude' && pointInRing(point, z.coords as LngLat[]))
    : false

  const areaMatch =
    !inExclude &&
    ((!!city && asList(f['city']).includes(city)) ||
      (!!zip && asList(f['zip']).includes(zip)) ||
      (!!point && includes.some((z) => pointInRing(point, z.coords as LngLat[]))))
  // Searches with no area of their own (whole-market) never count.
  if (!areaMatch) return false

  if (!home.price) return true
  const min = asNumber(f['minPrice']) ?? 0
  const max = asNumber(f['maxPrice']) ?? Infinity
  return min <= home.price * (1 + PRICE_TOLERANCE) && max >= home.price * (1 - PRICE_TOLERANCE)
}

/** Pure: hide counts below the public minimum. Exported for tests. */
export function publicBuyerCount(count: number): number | null {
  return count >= MIN_PUBLIC_BUYERS ? count : null
}

export async function countAreaBuyers(
  home: AreaBuyersHome,
  now: Date = new Date(),
): Promise<number | null> {
  const users = new Set<string>()

  // The site is new, so active saved searches are few: match in memory.
  const searches = await SavedSearchModel.find(
    { deliveryStatus: 'active' },
    { userId: 1, filters: 1, polygons: 1 },
  ).lean()
  for (const s of searches) {
    if (savedSearchFitsHome(s as SearchLike, home)) users.add(String(s.userId))
  }

  if (home.zip) {
    const since = new Date(now.getTime() - VIEW_LOOKBACK_DAYS * 24 * 60 * 60 * 1000)
    const viewers = await LeadViewEventModel.aggregate<{ _id: unknown }>([
      { $match: { zip: home.zip, forRent: false, viewedAt: { $gte: since } } },
      { $group: { _id: '$userId', listings: { $addToSet: '$mlsNumber' } } },
      { $match: { [`listings.${MIN_ZIP_VIEWS - 1}`]: { $exists: true } } },
    ])
    for (const v of viewers) users.add(String(v._id))
  }

  return publicBuyerCount(users.size)
}
