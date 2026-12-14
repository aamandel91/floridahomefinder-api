/**
 * Turns a lead's browsing into saved-search filters ("Homes picked for you").
 * Pure functions only, so the scoring is easy to test and to change.
 *
 * Rules follow Andy's "Saved Search Email Tracking & Auto Search Alerts" SOW,
 * Phase 2. Where Phase 2 gives no number, the "Search & Alerts Engine" SOW
 * (Workstream C) fills it in. Every threshold lives in RULES.
 *
 *  - First search, in order: the page the lead registered on (search, area,
 *    community or club page filters), else the listing they registered on,
 *    else their activity.
 *  - One listing view is enough: that home's community or city, price ±20%,
 *    beds ±1 and its property type.
 *  - With more activity: weighted profile (views, repeat views, favorites,
 *    searches, area pages), recent activity counts more.
 *  - Location level picked from context (community/club, zip, or cities),
 *    never a default zip fallback, with a reason for each choice.
 */

export const RULES = {
  halfLifeDays: 7,
  lookbackDays: 30,
  // Weights (Engine SOW C1)
  view: 1,
  maxRepeatBonus: 3,
  favorite: 4,
  searchLocation: 2,
  areaPage: 1,
  // One-view seed (Phase 2)
  seedPricePct: 0.2,
  seedBedsRange: 1,
  // Profile (Engine SOW C2)
  locationCoverage: 0.7,
  maxLocations: 3,
  communityShare: 0.4,
  zipShare: 0.4,
  pricePctLow: 0.2,
  pricePctHigh: 0.8,
  pricePad: 0.1,
  minBandWidth: 0.2,
  bedsPct: 0.2,
  typeShare: 0.2,
  featureShare: 0.8,
  featureMinViews: 5,
  seniorShare: 0.5,
} as const

export type HomeType = 'house' | 'condo' | 'townhouse' | 'villa'

/** MLS `style` values per home type (mirrors the site's filter bar). */
export const STYLES: Record<HomeType, string[]> = {
  house: ['Single Family Residence'],
  condo: ['Condominium', 'Apartment', 'Stock Cooperative'],
  townhouse: ['Townhouse'],
  villa: ['Villa'],
}

export const FEATURES = ['pool', 'waterfront', 'gated', 'golf', 'membership'] as const
export type Feature = (typeof FEATURES)[number]

export type BrowseRow = {
  kind: 'listing' | 'area' | 'search'
  key: string
  count: number
  lastAt: Date
  // listing facts
  price?: number
  beds?: number
  baths?: number
  homeType?: string
  city?: string
  neighborhood?: string
  zip?: string
  pool?: boolean
  waterfront?: boolean
  gated?: boolean
  golf?: boolean
  membership?: boolean
  senior?: boolean
  // area pages
  niche?: string
  // search pages
  cities?: string[]
  minPrice?: number
  maxPrice?: number
  minBeds?: number
}

export type AutoSearchFilters = Record<string, unknown> & {
  listingStatus: 'active'
  city?: string[]
  neighborhood?: string[]
  zip?: string
  minPrice?: number
  maxPrice?: number
  minBeds?: number
  maxBeds?: number
  minBaths?: number
  style?: string[]
  waterfront?: 'Y'
  pool?: 'Y'
  gated?: 'Y'
  golf?: 'Y'
  membership?: 'Y'
  /** 'Y' = 55+ only, 'N' = leave 55+ communities out. */
  senior55?: 'Y' | 'N'
}

export type AutoSearchResultShape = {
  filters: AutoSearchFilters
  /** One line per choice, for agents ("Cities: Boca Raton (80%) of their activity"). */
  reasons: string[]
  basis: 'registration_page' | 'one_listing' | 'activity'
}

export function decay(ageDays: number): number {
  return Math.pow(0.5, Math.max(0, ageDays) / RULES.halfLifeDays)
}

/** Weighted percentile (p in 0..1) of value/weight pairs. */
export function weightedPercentile(pairs: Array<[number, number]>, p: number): number | undefined {
  const sorted = pairs.filter(([v, w]) => Number.isFinite(v) && w > 0).sort((a, b) => a[0] - b[0])
  const total = sorted.reduce((s, [, w]) => s + w, 0)
  if (!total) return undefined
  let acc = 0
  for (const [v, w] of sorted) {
    acc += w
    if (acc / total >= p - 1e-9) return v
  }
  return sorted[sorted.length - 1]![0]
}

function priceStep(n: number): number {
  if (n < 1_000_000) return 25_000
  if (n < 2_000_000) return 50_000
  return 100_000
}
export function roundPriceDown(n: number): number {
  const step = priceStep(n)
  return Math.max(step, Math.floor(n / step) * step)
}
export function roundPriceUp(n: number): number {
  const step = priceStep(n)
  return Math.ceil(n / step) * step
}

const fmt = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`

/** "Port St. Lucie" and "port-st-lucie" (from a page URL) share one key. */
export function cityKey(city: string): string {
  return city.toLowerCase().replace(/[^a-z0-9]/g, '')
}

const clean = (s: string) => s.trim().replace(/\s+/g, ' ')

/** Niche page slug → feature or home-type hints. */
export function nicheHints(niche: string | undefined): { homeType?: HomeType; feature?: Feature; senior?: boolean } {
  const s = (niche || '').toLowerCase()
  if (!s) return {}
  if (s.includes('55')) return { senior: true }
  if (s.includes('pool')) return { feature: 'pool' }
  if (s.includes('waterfront') || s.includes('ocean') || s.includes('intracoastal')) return { feature: 'waterfront' }
  if (s.includes('gated')) return { feature: 'gated' }
  if (s.includes('golf') || s.includes('country-club')) return { feature: 'golf' }
  if (s.includes('condo')) return { homeType: 'condo' }
  if (s.includes('townho')) return { homeType: 'townhouse' }
  if (s.includes('villa')) return { homeType: 'villa' }
  if (s.includes('single-family') || s.includes('house')) return { homeType: 'house' }
  return {}
}

function isHomeType(t: unknown): t is HomeType {
  return t === 'house' || t === 'condo' || t === 'townhouse' || t === 'villa'
}

/** Phase 2 "one view": the home's community or city, price ±20%, beds ±1, its type. */
export function seedFromListing(row: BrowseRow): AutoSearchResultShape | null {
  if (!row.city) return null
  const f: AutoSearchFilters = { listingStatus: 'active', city: [clean(row.city)] }
  const reasons: string[] = []
  if (row.neighborhood) {
    f.neighborhood = [clean(row.neighborhood)]
    reasons.push(`Community: ${clean(row.neighborhood)}, ${clean(row.city)} (the home they viewed)`)
  } else {
    reasons.push(`City: ${clean(row.city)} (the home they viewed)`)
  }
  if (row.price) {
    f.minPrice = roundPriceDown(row.price * (1 - RULES.seedPricePct))
    f.maxPrice = roundPriceUp(row.price * (1 + RULES.seedPricePct))
    reasons.push(`Price: ${fmt(f.minPrice)}–${fmt(f.maxPrice)} (±20% of ${fmt(row.price)})`)
  }
  if (row.beds != null && row.beds >= 1) {
    f.minBeds = Math.max(1, row.beds - RULES.seedBedsRange)
    f.maxBeds = row.beds + RULES.seedBedsRange
    reasons.push(`Beds: ${f.minBeds}–${f.maxBeds} (±1 of ${row.beds})`)
  }
  if (isHomeType(row.homeType)) {
    f.style = [...STYLES[row.homeType]]
    reasons.push(`Type: ${row.homeType}`)
  }
  for (const feat of FEATURES) {
    if (row[feat]) {
      f[feat] = 'Y'
      reasons.push(`${featureLabel(feat)}: the home they viewed has it`)
    }
  }
  f.senior55 = row.senior ? 'Y' : 'N'
  if (row.senior) reasons.push('55+ only: the home they viewed is in a 55+ community')
  return { filters: f, reasons, basis: 'one_listing' }
}

/** Seed from the search or area page the lead registered on. */
export function seedFromPage(row: BrowseRow): AutoSearchResultShape | null {
  if (row.kind === 'listing') return seedFromListing(row)
  const f: AutoSearchFilters = { listingStatus: 'active', senior55: 'N' }
  const reasons: string[] = []
  if (row.kind === 'search') {
    const cities = (row.cities || []).map(clean).filter(Boolean)
    if (!cities.length && !row.zip) return null
    if (cities.length) f.city = cities.slice(0, RULES.maxLocations)
    if (row.neighborhood) f.neighborhood = [clean(row.neighborhood)]
    if (row.zip) f.zip = row.zip
    if (row.minPrice) f.minPrice = row.minPrice
    if (row.maxPrice) f.maxPrice = row.maxPrice
    if (row.minBeds) f.minBeds = row.minBeds
    reasons.push('All criteria: from the search they registered on')
  } else {
    if (!row.city) return null
    f.city = [clean(row.city)]
    if (row.neighborhood) f.neighborhood = [clean(row.neighborhood)]
    if (row.zip) f.zip = row.zip
    const hint = nicheHints(row.niche)
    if (hint.homeType) f.style = [...STYLES[hint.homeType]]
    if (hint.feature) f[hint.feature] = 'Y'
    if (hint.senior) f.senior55 = 'Y'
    const place = [row.neighborhood, row.zip, row.city].filter(Boolean).join(', ')
    reasons.push(`All criteria: from the ${place}${row.niche ? ` ${row.niche}` : ''} page they registered on`)
  }
  return { filters: f, reasons, basis: 'registration_page' }
}

function featureLabel(feat: Feature): string {
  return { pool: 'Private pool', waterfront: 'Waterfront', gated: 'Gated', golf: 'Golf community', membership: 'Membership club' }[feat]
}

type Loc = { label: string; weight: number; city: string }

/**
 * Builds the search from activity in the last 30 days. Returns null when
 * there is no listing or search activity in that window.
 */
export function buildFromActivity(
  rows: BrowseRow[],
  favorites: Map<string, Date>,
  now = new Date(),
): AutoSearchResultShape | null {
  const age = (d: Date) => (now.getTime() - new Date(d).getTime()) / 86_400_000
  const inWindow = rows.filter(
    (r) => age(r.lastAt) <= RULES.lookbackDays && !(r.niche || '').toLowerCase().includes('rent'),
  )

  // Listing weight: 1 per view, repeats +1 each up to +3, favorite +4; each
  // unit decays from the day it happened.
  const byListing = new Map<string, BrowseRow[]>()
  for (const r of inWindow) {
    if (r.kind !== 'listing') continue
    const list = byListing.get(r.key) || []
    list.push(r)
    byListing.set(r.key, list)
  }
  type L = { row: BrowseRow; w: number; views: number }
  const listings: L[] = []
  for (const [mls, list] of byListing) {
    list.sort((a, b) => new Date(a.lastAt).getTime() - new Date(b.lastAt).getTime())
    let units = 0
    let w = 0
    for (const r of list) {
      for (let i = 0; i < Math.max(1, r.count || 1) && units < 1 + RULES.maxRepeatBonus; i++) {
        w += RULES.view * decay(age(r.lastAt))
        units++
      }
    }
    const fav = favorites.get(mls)
    if (fav) w += RULES.favorite * decay(age(fav))
    listings.push({ row: list[list.length - 1]!, w, views: units })
  }
  const searches = inWindow.filter((r) => r.kind === 'search')
  if (!listings.length && !searches.length) return null

  const totalW = listings.reduce((s, l) => s + l.w, 0)
  const totalViews = listings.reduce((s, l) => s + l.views, 0)
  const reasons: string[] = []
  const f: AutoSearchFilters = { listingStatus: 'active' }

  // ---- Location ----
  const cityW = new Map<string, Loc>()
  const communityW = new Map<string, Loc>()
  const zipW = new Map<string, number>()
  const addCity = (name: string, w: number) => {
    const k = cityKey(name)
    const cur = cityW.get(k) || { label: clean(name), weight: 0, city: clean(name) }
    cur.weight += w
    cityW.set(k, cur)
  }
  for (const l of listings) {
    if (l.row.city) addCity(l.row.city, l.w)
    if (l.row.city && l.row.neighborhood) {
      const k = `${cityKey(l.row.city)}|${l.row.neighborhood.toLowerCase()}`
      const cur = communityW.get(k) || { label: clean(l.row.neighborhood), weight: 0, city: clean(l.row.city) }
      cur.weight += l.w
      communityW.set(k, cur)
    }
  }
  for (const s of searches) {
    const w = RULES.searchLocation * Math.max(1, s.count || 1) * decay(age(s.lastAt))
    for (const c of s.cities || []) addCity(c, w)
    if (s.zip) zipW.set(s.zip, (zipW.get(s.zip) || 0) + w)
  }
  for (const a of inWindow) {
    if (a.kind !== 'area' || !a.city) continue
    const w = RULES.areaPage * Math.max(1, a.count || 1) * decay(age(a.lastAt))
    // Area pages only boost places the lead also viewed homes or searched in,
    // so names keep the MLS spelling.
    const k = cityKey(a.city)
    if (cityW.has(k)) cityW.get(k)!.weight += w
    if (a.neighborhood) {
      const ck = `${k}|${a.neighborhood.toLowerCase()}`
      if (communityW.has(ck)) communityW.get(ck)!.weight += w
    }
    if (a.zip) zipW.set(a.zip, (zipW.get(a.zip) || 0) + w)
  }
  const locTotal = [...cityW.values()].reduce((s, c) => s + c.weight, 0)
  if (!locTotal) return null
  const topCommunity = [...communityW.values()].sort((a, b) => b.weight - a.weight)[0]
  const topZip = [...zipW.entries()].sort((a, b) => b[1] - a[1])[0]
  const pct = (w: number) => Math.round((w / locTotal) * 100)

  if (topCommunity && topCommunity.weight / locTotal >= RULES.communityShare) {
    f.city = [topCommunity.city]
    f.neighborhood = [topCommunity.label]
    reasons.push(`Community: ${topCommunity.label}, ${topCommunity.city} (${pct(topCommunity.weight)}% of their activity)`)
  } else if (topZip && topZip[1] / locTotal >= RULES.zipShare) {
    // Zip only when they searched a zip or visited zip pages, never as a fallback.
    f.zip = topZip[0]
    reasons.push(`Zip: ${topZip[0]} (they searched or browsed this zip)`)
  } else {
    const ranked = [...cityW.values()].sort((a, b) => b.weight - a.weight || a.label.localeCompare(b.label))
    const chosen: Loc[] = []
    let covered = 0
    for (const c of ranked) {
      if (chosen.length >= RULES.maxLocations) break
      chosen.push(c)
      covered += c.weight
      if (covered / locTotal >= RULES.locationCoverage) break
    }
    f.city = chosen.map((c) => c.label).sort()
    reasons.push(`Cities: ${chosen.map((c) => `${c.label} (${pct(c.weight)}%)`).join(', ')} of their activity`)
  }

  // ---- Price, beds, baths ----
  const price: Array<[number, number]> = []
  const beds: Array<[number, number]> = []
  const baths: Array<[number, number]> = []
  for (const l of listings) {
    if (l.row.price) price.push([l.row.price, l.w])
    if (l.row.beds != null) beds.push([l.row.beds, l.w])
    if (l.row.baths != null) baths.push([l.row.baths, l.w])
  }
  const lo = weightedPercentile(price, RULES.pricePctLow)
  const hi = weightedPercentile(price, RULES.pricePctHigh)
  if (lo && hi) {
    let min = lo * (1 - RULES.pricePad)
    let max = hi * (1 + RULES.pricePad)
    if (max < min * (1 + RULES.minBandWidth)) {
      const mid = (min + max) / 2
      min = mid / (1 + RULES.minBandWidth / 2)
      max = mid * (1 + RULES.minBandWidth / 2)
    }
    f.minPrice = roundPriceDown(min)
    f.maxPrice = roundPriceUp(max)
    reasons.push(`Price: ${fmt(f.minPrice)}–${fmt(f.maxPrice)} (middle of the prices they viewed, plus 10%)`)
  } else {
    const s = searches[searches.length - 1]
    if (s?.minPrice) f.minPrice = s.minPrice
    if (s?.maxPrice) f.maxPrice = s.maxPrice
    if (s?.minPrice || s?.maxPrice) reasons.push('Price: from their search')
  }
  const b = weightedPercentile(beds, RULES.bedsPct)
  if (b != null && Math.floor(b) >= 1) {
    f.minBeds = Math.floor(b)
    reasons.push(`Beds: ${f.minBeds}+ (most homes they viewed)`)
  }
  // Baths only with enough views and a real (2+) minimum most homes share.
  const ba = weightedPercentile(baths, RULES.bedsPct)
  if (ba != null && Math.floor(ba) >= 2 && totalViews >= RULES.featureMinViews) {
    f.minBaths = Math.floor(ba)
    reasons.push(`Baths: ${f.minBaths}+`)
  }

  // ---- Property type: every type with 20%+ of the weight ----
  const typeW = new Map<HomeType, number>()
  let typeTotal = 0
  for (const l of listings) {
    if (!isHomeType(l.row.homeType)) continue
    typeW.set(l.row.homeType, (typeW.get(l.row.homeType) || 0) + l.w)
    typeTotal += l.w
  }
  if (typeTotal) {
    const types = [...typeW.entries()].filter(([, w]) => w / typeTotal >= RULES.typeShare).map(([t]) => t)
    if (types.length) {
      f.style = types.flatMap((t) => STYLES[t])
      reasons.push(`Type: ${types.join(', ')}`)
    }
  }

  // ---- Features: 80% of weighted views and at least 5 views ----
  if (totalW > 0 && totalViews >= RULES.featureMinViews) {
    for (const feat of FEATURES) {
      const w = listings.filter((l) => l.row[feat]).reduce((s, l) => s + l.w, 0)
      if (w / totalW >= RULES.featureShare) {
        f[feat] = 'Y'
        reasons.push(`${featureLabel(feat)}: ${Math.round((w / totalW) * 100)}% of homes they viewed`)
      }
    }
  }

  // ---- 55+: left out unless half of their views are 55+ ----
  if (totalW > 0) {
    const sw = listings.filter((l) => l.row.senior).reduce((s, l) => s + l.w, 0)
    f.senior55 = sw / totalW >= RULES.seniorShare ? 'Y' : 'N'
    if (f.senior55 === 'Y') reasons.push(`55+ only: ${Math.round((sw / totalW) * 100)}% of homes they viewed`)
  } else {
    f.senior55 = 'N'
  }

  return { filters: f, reasons, basis: 'activity' }
}

/**
 * Engine SOW C4: apply a new version only when it changes in a way the lead
 * would notice: different locations, price midpoint moved 15%+, different
 * property types, different minimum beds, or a feature added or removed.
 */
export function isMeaningfulChange(a: AutoSearchFilters, b: AutoSearchFilters): boolean {
  const set = (v: unknown) => JSON.stringify([...((v as string[]) || [])].sort())
  if (set(a.city) !== set(b.city) || set(a.neighborhood) !== set(b.neighborhood) || a.zip !== b.zip) return true
  if (set(a.style) !== set(b.style)) return true
  if ((a.minBeds || 0) !== (b.minBeds || 0)) return true
  for (const feat of FEATURES) if (a[feat] !== b[feat]) return true
  if (a.senior55 !== b.senior55) return true
  const mid = (f: AutoSearchFilters) =>
    f.minPrice && f.maxPrice ? (f.minPrice + f.maxPrice) / 2 : f.minPrice || f.maxPrice || 0
  const ma = mid(a)
  const mb = mid(b)
  if (!ma || !mb) return ma !== mb
  return Math.abs(mb - ma) / ma >= 0.15
}

/** Plain words, e.g. "3+ bedroom condos in Boca Raton between $550,000 and $700,000, with a private pool". */
export function describeAutoSearch(f: AutoSearchFilters): string {
  const types = (Object.keys(STYLES) as HomeType[]).filter((t) => f.style?.some((s) => STYLES[t].includes(s)))
  const words: Record<HomeType, string> = {
    house: 'single-family homes',
    condo: 'condos',
    townhouse: 'townhouses',
    villa: 'villas',
  }
  const typeWord = types.length ? types.map((t) => words[t]).join(' and ') : 'homes'
  const bedWord = f.minBeds ? `${f.minBeds}${f.maxBeds ? `-${f.maxBeds}` : '+'} bedroom ` : ''
  const where = f.neighborhood?.length
    ? `${f.neighborhood.join(', ')} in ${(f.city || []).join(', ')}`
    : f.zip
      ? `zip ${f.zip}`
      : (f.city || []).join(', ') || 'South Florida'
  let s = `${bedWord}${typeWord} in ${where}`
  if (f.minPrice && f.maxPrice) s += ` between ${fmt(f.minPrice)} and ${fmt(f.maxPrice)}`
  else if (f.minPrice) s += ` from ${fmt(f.minPrice)}`
  else if (f.maxPrice) s += ` up to ${fmt(f.maxPrice)}`
  const extras: string[] = []
  if (f.pool) extras.push('a private pool')
  if (f.waterfront) extras.push('waterfront')
  if (f.gated) extras.push('a gated community')
  if (f.golf) extras.push('a golf community')
  if (f.membership) extras.push('a membership club')
  if (extras.length) s += `, with ${extras.join(', ')}`
  if (f.senior55 === 'Y') s += ', 55+ communities only'
  return s
}

/**
 * The SureSend tag a lead needs before FHF makes or sends an auto-search
 * (Andy 2026-12-14). Removing the tag pauses it.
 */
export function autoSearchTag(): string {
  return process.env['AUTO_SEARCH_TAG']?.trim() || 'FHF Auto Search'
}
