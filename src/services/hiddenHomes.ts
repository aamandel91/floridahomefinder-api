/**
 * "Not for me" (Andy 2026-12-17, Sierra webinar).
 *
 * What hiding a home changes:
 * - The home never shows again in that visitor's alert emails, the homepage
 *   "Just for you" row or "also viewed". The site also hides it from their
 *   search results and rails. They can bring it back from "Hidden homes".
 * - The auto-search ("Homes picked for you") stops counting that view and
 *   learns from the reason (hiddenHomeNudges). Searches the lead or an agent
 *   built by hand are never changed; only the home is left out of them.
 * - A signed-in lead's agent sees "Not for me: address (reason)" in SureSend.
 */
import { HIDE_REASONS, HiddenHomeModel, type HideReason } from '../models/HiddenHome.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { roundPriceDown, type AutoSearchFilters } from './autoSearchProfile.js'

export const NUDGE_RULES = {
  /** "Price": a hidden home within 10% of the top of the range pulls it down 10%. */
  priceCut: 0.9,
  /** At most this many 10% price steps, however many homes were hidden. */
  maxPriceSteps: 2,
  /** "Location": this many hidden homes in one community drops it. */
  locationDrop: 3,
} as const

export const REASON_LABELS: Record<HideReason, string> = {
  price: 'Price',
  location: 'Location',
  size: 'Size or layout',
  condition: 'Condition',
  fees: 'HOA or fees',
  other: 'Other',
}

export type HiddenRow = {
  mlsNumber: string
  reason?: HideReason
  price?: number
  sqft?: number
  neighborhood?: string
}

function num(v: unknown): number | undefined {
  const n = typeof v === 'string' ? parseFloat(v) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) && n > 0 ? n : undefined
}

function text(v: unknown, max = 120): string | undefined {
  if (typeof v !== 'string') return undefined
  const t = v.trim().replace(/\s+/g, ' ')
  return t ? t.slice(0, max) : undefined
}

export function isHideReason(v: unknown): v is HideReason {
  return typeof v === 'string' && (HIDE_REASONS as readonly string[]).includes(v)
}

/**
 * The auto-search after the visitor's "Not for me" reasons. Pure (tested).
 * - price: a hidden home priced at 90%+ of the max lowers the max 10% (two
 *   steps at most, never below the min).
 * - size: the min square feet moves just above the largest home hidden for size.
 * - location: 3+ hidden homes in one community take it off the list (unless
 *   it's the only one left).
 * Condition, fees and other only hide the home.
 */
export function hiddenHomeNudges(
  filters: AutoSearchFilters,
  hidden: HiddenRow[],
): { filters: AutoSearchFilters; reasons: string[] } {
  const f: AutoSearchFilters = { ...filters }
  const reasons: string[] = []

  const priceRows = hidden.filter((h) => h.reason === 'price' && h.price)
  let steps = 0
  for (const h of priceRows.sort((a, b) => (b.price || 0) - (a.price || 0))) {
    if (steps >= NUDGE_RULES.maxPriceSteps || !f.maxPrice) break
    if ((h.price || 0) < f.maxPrice * NUDGE_RULES.priceCut) continue
    const next = roundPriceDown(f.maxPrice * NUDGE_RULES.priceCut)
    if (f.minPrice && next <= f.minPrice) break
    f.maxPrice = next
    steps++
  }
  if (steps) reasons.push(`Not for me: price on ${priceRows.length} home${priceRows.length === 1 ? '' : 's'}, top of range lowered`)

  const sizeRows = hidden.filter((h) => h.reason === 'size' && h.sqft)
  if (sizeRows.length) {
    const biggest = Math.max(...sizeRows.map((h) => h.sqft || 0))
    const min = Math.ceil((biggest + 1) / 100) * 100
    const current = typeof f['minSqft'] === 'number' ? (f['minSqft'] as number) : 0
    if (min > current) {
      f['minSqft'] = min
      reasons.push(`Not for me: size on ${sizeRows.length} home${sizeRows.length === 1 ? '' : 's'}, min ${min.toLocaleString('en-US')} sq ft`)
    }
  }

  if (f.neighborhood?.length) {
    const counts = new Map<string, number>()
    for (const h of hidden) {
      if (h.reason !== 'location' || !h.neighborhood) continue
      const k = h.neighborhood.toLowerCase()
      counts.set(k, (counts.get(k) || 0) + 1)
    }
    const dropped = f.neighborhood.filter((n) => (counts.get(n.toLowerCase()) || 0) >= NUDGE_RULES.locationDrop)
    if (dropped.length && dropped.length < f.neighborhood.length) {
      f.neighborhood = f.neighborhood.filter((n) => !dropped.includes(n))
      reasons.push(`Not for me: location, dropped ${dropped.join(', ')}`)
    }
  }
  return { filters: f, reasons }
}

/** Hidden homes for these visitor ids (a lead's browsers), newest first. */
export async function hiddenFor(visitorIds: string[]): Promise<HiddenRow[]> {
  if (!visitorIds.length) return []
  const rows = await HiddenHomeModel.find({ visitorId: { $in: visitorIds } })
    .sort({ hiddenAt: -1 })
    .limit(500)
    .lean()
  return rows.map((r) => ({
    mlsNumber: r.mlsNumber,
    reason: r.reason,
    price: r.price,
    sqft: r.sqft,
    neighborhood: r.neighborhood,
  }))
}

/** MLS numbers a signed-in lead hid on any of their browsers. */
export async function hiddenMlsForUser(userId: unknown): Promise<Set<string>> {
  const user = await SiteUserModel.findById(userId, { browseVisitorIds: 1 }).lean()
  const rows = await hiddenFor(user?.browseVisitorIds || [])
  return new Set(rows.map((r) => r.mlsNumber))
}

export async function hideHome(
  visitorId: string,
  mlsNumber: string,
  input: Record<string, unknown>,
  now = new Date(),
): Promise<void> {
  const reason = isHideReason(input['reason']) ? input['reason'] : undefined
  const listing = (input['listing'] && typeof input['listing'] === 'object' ? input['listing'] : {}) as Record<string, unknown>
  const set: Record<string, unknown> = {
    hiddenAt: now,
    price: num(listing['price']),
    sqft: num(listing['sqft']),
    beds: num(listing['beds']),
    city: text(listing['city'], 80),
    neighborhood: text(listing['neighborhood'], 80),
    zip: text(listing['zip'], 10),
    address: text(listing['address']),
  }
  for (const k of Object.keys(set)) if (set[k] === undefined) delete set[k]
  if (reason) set['reason'] = reason
  await HiddenHomeModel.updateOne({ visitorId, mlsNumber }, { $set: set }, { upsert: true })

  // A signed-in lead's agent sees it in SureSend.
  const user = await SiteUserModel.findOne({ browseVisitorIds: visitorId }, { email: 1 }).lean()
  if (user?.email) {
    const address = (set['address'] as string | undefined) || `MLS ${mlsNumber}`
    const why = reason ? ` (${REASON_LABELS[reason]})` : ''
    // Loaded here so this module's pure parts load without the app config.
    const { trackLeadActivitySafe } = await import('./leadActivity.js')
    void trackLeadActivitySafe({
      email: user.email,
      ruusterEvent: 'lead.listing_hidden',
      note: { subject: `Not for me: ${address}${why}`, body: `The lead tapped "Not for me" on ${address}${why}. It's hidden from their searches and alerts.` },
      message: `Not for me: ${address}${why}`,
    })
  }
}

export async function unhideHome(visitorId: string, mlsNumber: string): Promise<void> {
  await HiddenHomeModel.deleteOne({ visitorId, mlsNumber })
}
