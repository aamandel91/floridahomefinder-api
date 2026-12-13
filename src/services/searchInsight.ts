/**
 * "What they're looking for": a plain-English read of a buyer's recent
 * activity (homes viewed, homes saved, saved searches) for the agent, posted
 * as a SureSend note. A new note goes out only when the picture shifts
 * (area, price, size, type, pool/waterfront, new saved search), at most one
 * a day. Pure functions here; the job lives in searchInsightJob.ts.
 */
import { describeCriteria, joinAnd } from './savedSearchSummary.js'

export type HomeKind = 'condo' | 'townhome' | 'house'

export type ListingFacts = {
  mlsNumber: string
  city?: string
  price?: number
  beds?: number
  kind?: HomeKind
  pool?: boolean
  waterfront?: boolean
}

/** One home the buyer touched. Favorites count 3x a view. */
export type InsightSignal = { mlsNumber: string; at: Date; favorite?: boolean }

export type InsightProfile = {
  homes: number
  favorites: number
  cities: Array<{ name: string; share: number }>
  priceLow?: number
  priceHigh?: number
  beds?: number
  kind?: HomeKind
  pool: boolean
  waterfront: boolean
  searches: string[]
}

export const INSIGHT_MIN_HOMES = 3
const HALF_LIFE_DAYS = 45
const DAY_MS = 24 * 60 * 60 * 1000

function yes(v: unknown): boolean {
  if (v === true) return true
  const s = String(v ?? '').trim().toLowerCase()
  return s === 'y' || s === 'yes' || s === 'true'
}

/** Pull the few fields the profile needs from a Repliers listing. */
export function listingFacts(raw: Record<string, unknown>): ListingFacts | null {
  const mlsNumber = String(raw['mlsNumber'] || '')
  if (!mlsNumber) return null
  const address = (raw['address'] || {}) as Record<string, unknown>
  const details = (raw['details'] || {}) as Record<string, unknown>
  const rawFields = (raw['raw'] || {}) as Record<string, unknown>
  const type = `${details['propertyType'] ?? ''} ${details['style'] ?? ''} ${raw['class'] ?? ''}`.toLowerCase()
  const kind: HomeKind = type.includes('town')
    ? 'townhome'
    : type.includes('condo')
      ? 'condo'
      : 'house'
  const price = Number(raw['listPrice'])
  const beds = Number(details['numBedrooms'])
  const city = typeof address['city'] === 'string' ? address['city'].trim() : ''
  return {
    mlsNumber,
    ...(city ? { city } : {}),
    ...(Number.isFinite(price) && price > 0 ? { price } : {}),
    ...(Number.isFinite(beds) && beds > 0 ? { beds } : {}),
    kind,
    pool: yes(rawFields['PoolPrivateYN']),
    waterfront: yes(rawFields['WaterfrontYN']) || yes(details['waterfront']),
  }
}

function weightedQuantile(points: Array<{ v: number; w: number }>, q: number): number {
  const sorted = [...points].sort((a, b) => a.v - b.v)
  const total = sorted.reduce((s, p) => s + p.w, 0)
  let run = 0
  for (const p of sorted) {
    run += p.w
    if (run >= q * total) return p.v
  }
  return sorted[sorted.length - 1].v
}

function roundPrice(n: number): number {
  const step = n >= 1_000_000 ? 50_000 : n >= 300_000 ? 25_000 : 10_000
  return Math.round(n / step) * step
}

/**
 * Weighted read of what the buyer looks at. Recent activity counts more
 * (45-day half-life). Returns null under INSIGHT_MIN_HOMES distinct homes.
 */
export function buildInsightProfile(
  signals: InsightSignal[],
  facts: Map<string, ListingFacts>,
  searchCriteria: Array<Record<string, unknown>>,
  now = new Date(),
): InsightProfile | null {
  const weightByHome = new Map<string, number>()
  const favs = new Set<string>()
  for (const s of signals) {
    if (!facts.has(s.mlsNumber)) continue
    const age = Math.max(0, (now.getTime() - s.at.getTime()) / DAY_MS)
    const w = (s.favorite ? 3 : 1) * Math.pow(0.5, age / HALF_LIFE_DAYS)
    weightByHome.set(s.mlsNumber, (weightByHome.get(s.mlsNumber) ?? 0) + w)
    if (s.favorite) favs.add(s.mlsNumber)
  }
  if (weightByHome.size < INSIGHT_MIN_HOMES) return null

  let total = 0
  const cityW = new Map<string, number>()
  const kindW = new Map<HomeKind, number>()
  const prices: Array<{ v: number; w: number }> = []
  const beds: Array<{ v: number; w: number }> = []
  let poolW = 0
  let waterW = 0
  for (const [mls, w] of weightByHome) {
    const f = facts.get(mls)!
    total += w
    if (f.city) cityW.set(f.city, (cityW.get(f.city) ?? 0) + w)
    if (f.kind) kindW.set(f.kind, (kindW.get(f.kind) ?? 0) + w)
    if (f.price) prices.push({ v: f.price, w })
    if (f.beds) beds.push({ v: f.beds, w })
    if (f.pool) poolW += w
    if (f.waterfront) waterW += w
  }

  const cities = [...cityW.entries()]
    .map(([name, w]) => ({ name, share: w / total }))
    .sort((a, b) => b.share - a.share)
    .filter((c, i) => i === 0 || c.share >= 0.15)
    .slice(0, 3)
  const topKind = [...kindW.entries()].sort((a, b) => b[1] - a[1])[0]

  return {
    homes: weightByHome.size,
    favorites: favs.size,
    cities,
    ...(prices.length
      ? {
          priceLow: roundPrice(weightedQuantile(prices, 0.25)),
          priceHigh: roundPrice(weightedQuantile(prices, 0.75)),
        }
      : {}),
    ...(beds.length ? { beds: Math.round(weightedQuantile(beds, 0.5)) } : {}),
    ...(topKind && topKind[1] / total >= 0.6 ? { kind: topKind[0] } : {}),
    pool: poolW / total >= 0.5,
    waterfront: waterW / total >= 0.5,
    searches: searchCriteria.map((c) => describeCriteria(c)).filter(Boolean),
  }
}

function money(n: number): string {
  if (n >= 1_000_000) return `$${parseFloat((n / 1_000_000).toFixed(2))}M`
  return `$${Math.round(n / 1000)}K`
}

const KIND_NOUN: Record<HomeKind, string> = {
  condo: 'condos',
  townhome: 'townhomes',
  house: 'single family homes',
}

function priceText(p: InsightProfile): string {
  if (!p.priceLow || !p.priceHigh) return ''
  return p.priceLow === p.priceHigh ? `around ${money(p.priceLow)}` : `${money(p.priceLow)} to ${money(p.priceHigh)}`
}

/** The note body: one read of the buyer, then the evidence behind it. */
export function insightSummary(p: InsightProfile): string {
  const noun = p.kind ? KIND_NOUN[p.kind] : 'homes'
  const what = p.beds ? `${p.beds}-bed ${noun}` : noun
  const where = p.cities.length
    ? ` in ${joinAnd(p.cities.map((c, i) => (i === 0 && p.cities.length > 1 ? `${c.name} (${Math.round(c.share * 100)}%)` : c.name)))}`
    : ''
  const price = priceText(p)
  const lines = [`Looking at ${what}${where}${price ? `, mostly ${price}` : ''}.`]
  const extras = [p.pool ? 'a pool' : '', p.waterfront ? 'waterfront' : ''].filter(Boolean)
  if (extras.length) lines.push(`Most homes they look at have ${joinAnd(extras)}.`)
  if (p.searches.length) lines.push(`Saved searches: ${p.searches.join('; ')}.`)
  lines.push(
    `Based on ${p.homes} homes viewed${p.favorites ? ` and ${p.favorites} saved` : ''} in the last 90 days.`,
  )
  return lines.join('\n')
}

/** What shifted since the last note. Empty = nothing worth a new note. */
export function insightChanges(prev: InsightProfile, next: InsightProfile): string[] {
  const out: string[] = []
  const prevTop = prev.cities[0]?.name
  const nextTop = next.cities[0]?.name
  const prevCities = new Set(prev.cities.map((c) => c.name))
  if (nextTop && prevTop && nextTop !== prevTop) {
    out.push(`Now looking mostly in ${nextTop} (was ${prevTop}).`)
  } else {
    const added = next.cities.filter((c) => !prevCities.has(c.name)).map((c) => c.name)
    if (added.length) out.push(`Started looking in ${joinAnd(added)}.`)
  }
  if (prev.priceLow && prev.priceHigh && next.priceLow && next.priceHigh) {
    const a = (prev.priceLow + prev.priceHigh) / 2
    const b = (next.priceLow + next.priceHigh) / 2
    if (Math.abs(b - a) / a > 0.1) {
      out.push(`Price range moved ${b > a ? 'up' : 'down'}: now ${priceText(next)} (was ${priceText(prev)}).`)
    }
  }
  if (prev.beds && next.beds && prev.beds !== next.beds) {
    out.push(`Now looking at ${next.beds}-bed homes (was ${prev.beds}).`)
  }
  if (prev.kind && next.kind && prev.kind !== next.kind) {
    out.push(`Switched from ${KIND_NOUN[prev.kind]} to ${KIND_NOUN[next.kind]}.`)
  }
  if (next.pool && !prev.pool) out.push('Now mostly looking at homes with a pool.')
  if (next.waterfront && !prev.waterfront) out.push('Now mostly looking at waterfront homes.')
  const prevSearches = new Set(prev.searches)
  for (const s of next.searches) if (!prevSearches.has(s)) out.push(`New saved search: ${s}.`)
  return out
}
