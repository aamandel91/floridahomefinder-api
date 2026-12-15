import { tenant } from '../config/tenant.config.js'
import type { LeadActivity } from './leadActivity.js'

/**
 * Signed-in home search -> SureSend `property_search` event.
 *
 * The search page posts one history entry per distinct set of filters (map
 * pans do not count), so this fires once per real search. The event carries
 * SureSend's `propertySearch` fields (city, ZIP, price, beds, baths, type,
 * link) and a feed line like "Searched Weston, 3+ beds, $500K–$900K".
 */

function strings(v: unknown): string[] {
  const list = Array.isArray(v) ? v : [v]
  return list.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim())
}

function positive(v: unknown): number | undefined {
  const n = Number(v)
  return v != null && v !== '' && Number.isFinite(n) && n > 0 ? n : undefined
}

/** Pure builder; exported for tests. */
export function buildSearchActivity(input: {
  email: string
  filters: Record<string, unknown>
  label?: string
}): LeadActivity {
  const f = input.filters
  const path = typeof f['url'] === 'string' ? f['url'] : ''
  const searchUrl = path.startsWith('/')
    ? `${tenant.brand.siteUrl.replace(/\/$/, '')}${path}`
    : undefined
  const cities = strings(f['cities'])
  const neighborhoods = strings(f['neighborhoods'])
  const zips = strings(f['zips'])
  const types = strings(f['propertyType'])
  const location = typeof f['location'] === 'string' ? f['location'].trim() : ''
  const minPrice = positive(f['minPrice'])
  const maxPrice = positive(f['maxPrice'])
  const minBeds = positive(f['minBeds'])
  const minBaths = positive(f['minBaths'])
  const resultCount = Number(f['resultCount'])
  const hasCount = f['resultCount'] != null && Number.isFinite(resultCount)

  const propertySearch: Record<string, string | number | string[]> = {}
  if (cities[0] || (!neighborhoods[0] && !zips[0] && location)) propertySearch['city'] = cities.join(', ') || location
  if (neighborhoods[0]) propertySearch['neighborhood'] = neighborhoods.join(', ')
  if (zips.length) propertySearch['code'] = zips
  propertySearch['state'] = 'FL'
  if (minPrice) propertySearch['minPrice'] = Math.round(minPrice)
  if (maxPrice) propertySearch['maxPrice'] = Math.round(maxPrice)
  if (minBeds) propertySearch['minBedrooms'] = Math.round(minBeds)
  if (minBaths) propertySearch['minBathrooms'] = minBaths
  if (types.length) propertySearch['type'] = types.join(', ')
  if (searchUrl) propertySearch['searchUrl'] = searchUrl

  const what = input.label || location || 'South Florida'
  const message = `Searched ${what}${hasCount ? ` (${resultCount.toLocaleString('en-US')} homes)` : ''}`

  return {
    email: input.email,
    eventType: 'property_search',
    ruusterEvent: 'lead.search',
    message,
    ...(searchUrl ? { pageUrl: searchUrl } : {}),
    propertySearch,
    metadata: {
      source: 'search_page',
      ...(hasCount ? { resultCount } : {}),
      ...(location ? { location } : {}),
    },
  }
}
