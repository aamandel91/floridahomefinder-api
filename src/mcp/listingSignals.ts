import config from '../config.js'
import { isCommercialListing } from '../config/excludedPropertyTypes.js'
import { LeadViewEventModel } from '../models/LeadViewEvent.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { ListingCoViewModel } from '../models/ListingCoView.js'
import { coViewedMlsNumbers } from '../services/alsoViewed.js'
import { newestLeadEvents } from '../services/leadEvents.js'
import type { Candidate } from '../services/reverseProspecting.js'
import type { McpContext } from './context.js'

const DAY_MS = 86_400_000

export type Listing = Record<string, any>

/** One listing by MLS number from either board. Commercial listings are refused. */
export async function loadListing(ctx: McpContext, mlsNumber: string): Promise<Listing> {
  const boards: number[] = config.settings.defaults.boardId
  let lastErr: unknown
  for (const boardId of boards) {
    try {
      const l = (await ctx.listings.single({ mlsNumber, boardId })) as Listing
      if (l?.mlsNumber) {
        if (isCommercialListing(l)) throw new Error(`Listing ${mlsNumber} is commercial; commercial listings are not shown.`)
        return { ...l, boardId: l.boardId ?? boardId }
      }
    } catch (err) {
      lastErr = err
      if (err instanceof Error && /commercial/.test(err.message)) throw err
    }
  }
  throw new Error(
    `Listing ${mlsNumber} not found on boards ${boards.join(', ')}${lastErr instanceof Error ? ` (${lastErr.message})` : ''}`,
  )
}

function num(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v.replace(/[$,]/g, '')) : v
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined
}

export function addressLine(l: Listing): string {
  const a = (l['address'] || {}) as Record<string, unknown>
  const street = [a['streetNumber'], a['streetDirectionPrefix'], a['streetName'], a['streetSuffix'], a['streetDirection']]
    .filter(Boolean)
    .join(' ')
  const unit = a['unitNumber'] ? ` #${a['unitNumber']}` : ''
  return `${street}${unit}${a['city'] ? `, ${a['city']}` : ''}`
}

/** The matcher's view of a home, in any of our counties (not only Broward/Palm Beach). */
export function candidateFromListing(l: Listing, priceOverride?: number): Omit<Candidate, 'trigger'> | null {
  const a = (l['address'] || {}) as Record<string, unknown>
  const map = (l['map'] || {}) as Record<string, unknown>
  const d = (l['details'] || {}) as Record<string, unknown>
  const listPrice = priceOverride ?? num(l['listPrice'])
  if (!l['mlsNumber'] || !listPrice) return null
  const lat = Number(map['latitude'])
  const long = Number(map['longitude'])
  return {
    mlsNumber: String(l['mlsNumber']),
    listPrice,
    address: addressLine(l),
    zip: a['zip'] ? String(a['zip']).slice(0, 5) : undefined,
    city: a['city'] ? String(a['city']) : undefined,
    lat: Number.isFinite(lat) && lat !== 0 ? lat : undefined,
    long: Number.isFinite(long) && long !== 0 ? long : undefined,
    beds: num(d['numBedrooms']),
    agentIds: (Array.isArray(l['agents']) ? l['agents'] : [])
      .map((x: Record<string, unknown>) => (x?.['agentId'] ? String(x['agentId']) : ''))
      .filter(Boolean),
  }
}

export type ListingEngagement = {
  mlsNumber: string
  visitors: { last7Days: number; last30Days: number; last90Days: number }
  signedInViews: { last7Days: number; last30Days: number; distinctViewers30Days: number }
  favorites: number
  tourRequests90Days: number
  shares90Days: number
  alsoViewed: string[]
  note: string
}

/**
 * Website activity on one listing. Visitors = distinct browsers (signed in or
 * not) that opened the listing page, from the also-viewed log (90 days).
 */
export async function listingEngagement(mlsNumber: string, now = new Date()): Promise<ListingEngagement> {
  const ago = (d: number) => new Date(now.getTime() - d * DAY_MS)
  const [v7, v30, v90, s7, s30, viewers30, favorites, events, alsoViewed] = await Promise.all([
    ListingCoViewModel.countDocuments({ mlsNumber, viewedAt: { $gte: ago(7) } }),
    ListingCoViewModel.countDocuments({ mlsNumber, viewedAt: { $gte: ago(30) } }),
    ListingCoViewModel.countDocuments({ mlsNumber, viewedAt: { $gte: ago(90) } }),
    LeadViewEventModel.countDocuments({ mlsNumber, viewedAt: { $gte: ago(7) } }),
    LeadViewEventModel.countDocuments({ mlsNumber, viewedAt: { $gte: ago(30) } }),
    LeadViewEventModel.distinct('userId', { mlsNumber, viewedAt: { $gte: ago(30) } }),
    SiteUserModel.countDocuments({ 'favorites.mlsNumber': mlsNumber }),
    propertyEvents(mlsNumber, ['lead.tour_request', 'lead.share'], ago(90)),
    coViewedMlsNumbers(mlsNumber).catch(() => []),
  ])
  return {
    mlsNumber,
    visitors: { last7Days: v7, last30Days: v30, last90Days: v90 },
    signedInViews: { last7Days: s7, last30Days: s30, distinctViewers30Days: viewers30.length },
    favorites,
    tourRequests90Days: events.filter((e) => e.kind === 'lead.tour_request').length,
    shares90Days: events.filter((e) => e.kind === 'lead.share').length,
    alsoViewed: alsoViewed.slice(0, 8),
    note: 'Visitors count each browser once per window. Views on other sites (Zillow, MLS) are not included.',
  }
}

/** Lead events about one listing since a date (tour requests, shares, favorites...). */
export async function propertyEvents(mlsNumber: string, kinds: string[], since: Date) {
  const { events } = await newestLeadEvents({ since, kinds, mlsNumber, max: 2000 })
  return events.map((e) => ({ kind: e.kind, occurredAt: e.occurredAt, email: e.data.lead?.email, name: e.data.lead?.name }))
}

/** Signed-in people who viewed or saved this listing (90 days of views). */
export async function listingPeople(mlsNumber: string, now = new Date()) {
  const since = new Date(now.getTime() - 90 * DAY_MS)
  const [views, savers] = await Promise.all([
    LeadViewEventModel.aggregate<{ _id: string; views: number; last: Date }>([
      { $match: { mlsNumber, viewedAt: { $gte: since } } },
      { $group: { _id: '$email', views: { $sum: 1 }, last: { $max: '$viewedAt' } } },
      { $sort: { last: -1 } },
      { $limit: 200 },
    ]),
    SiteUserModel.find({ 'favorites.mlsNumber': mlsNumber }).select('email name favorites lastActivityAt').limit(200).lean(),
  ])
  const people = new Map<string, { email: string; name?: string; views: number; lastViewedAt?: Date; savedAt?: unknown }>()
  for (const v of views) people.set(v._id, { email: v._id, views: v.views, lastViewedAt: v.last })
  for (const u of savers) {
    const fav = (u.favorites as Array<Record<string, unknown>>).find((f) => f['mlsNumber'] === mlsNumber)
    const row = people.get(u.email) ?? { email: u.email, views: 0 }
    people.set(u.email, { ...row, name: u.name, savedAt: fav?.['savedAt'] ?? true })
  }
  const missingNames = [...people.values()].filter((p) => !p.name).map((p) => p.email)
  if (missingNames.length) {
    const users = await SiteUserModel.find({ email: { $in: missingNames } }).select('email name').lean()
    for (const u of users) {
      const row = people.get(u.email)
      if (row) row.name = u.name
    }
  }
  return [...people.values()].sort(
    (a, b) => Number(!!b.savedAt) - Number(!!a.savedAt) || b.views - a.views,
  )
}
