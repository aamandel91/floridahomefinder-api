/**
 * Pure rules for seller_report (unit tested in sellerReportRules.test.ts).
 *
 * Andy's weekly seller report (Grok, built on the Repliers MCP; sample
 * B26105591) picks comps like this, and so does this tool:
 *   - subdivision first, then within the radius (1 mile), then the same city;
 *   - same beds and living area within 15%; when that leaves fewer than 3,
 *     also 20% or one more bedroom, flagged "expanded";
 *   - non-waterfront first for a non-waterfront home (and the reverse);
 *   - a similarity score orders the rest;
 *   - sold prices net of seller concessions, moved to today by the ZIP's
 *     $/sq ft trend (capped 1% a month; skipped under 10 sales).
 */

export type Subject = {
  mlsNumber: string
  address: string
  city?: string
  zip?: string
  subdivision?: string
  lat?: number
  long?: number
  beds?: number
  baths?: number
  sqft?: number
  yearBuilt?: number
  waterfront?: boolean
  pool?: boolean
  listPrice?: number
  originalPrice?: number
  daysOnMarket?: number
}

export type Comp = {
  mlsNumber: string
  address: string
  status: string
  city?: string
  zip?: string
  subdivision?: string
  lat?: number
  long?: number
  beds?: number
  baths?: number
  sqft?: number
  yearBuilt?: number
  waterfront?: boolean
  pool?: boolean
  listPrice?: number
  originalPrice?: number
  soldPrice?: number
  concessions?: number
  closedDate?: string
  updatedOn?: string
  daysOnMarket?: number
}

export type RankedComp = Comp & {
  distanceMi?: number
  sameSubdivision: boolean
  tier: 'core' | 'expanded'
  flags: string[]
  score: number
  pricePerSqft?: number
  netSoldPrice?: number
  adjustedSoldPrice?: number
  saleToList?: number
}

export const CORE_SQFT_BAND = 0.15
export const EXPANDED_SQFT_BAND = 0.2
export const MIN_CORE = 3
export const TREND_MIN_SALES = 10
export const TREND_CAP_PER_MONTH = 0.01

function yes(v: unknown): boolean | undefined {
  if (v == null || v === '') return undefined
  const s = String(v).trim().toLowerCase()
  if (['y', 'yes', 'true', '1'].includes(s)) return true
  if (['n', 'no', 'false', '0'].includes(s)) return false
  return undefined
}

function num(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v.replace(/[$,]/g, '')) : v
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined
}

/** Repliers listing → Comp. */
export function toComp(l: Record<string, any>): Comp {
  const a = (l['address'] || {}) as Record<string, unknown>
  const d = (l['details'] || {}) as Record<string, unknown>
  const raw = (l['raw'] || {}) as Record<string, unknown>
  const map = (l['map'] || {}) as Record<string, unknown>
  const ts = (l['timestamps'] || {}) as Record<string, unknown>
  const street = [a['streetNumber'], a['streetDirectionPrefix'], a['streetName'], a['streetSuffix'], a['streetDirection']]
    .filter(Boolean)
    .join(' ')
  const lat = Number(map['latitude'])
  const long = Number(map['longitude'])
  const closed = String(ts['closedDate'] || l['soldDate'] || '').slice(0, 10)
  return {
    mlsNumber: String(l['mlsNumber'] ?? ''),
    address: `${street}${a['unitNumber'] ? ` #${a['unitNumber']}` : ''}${a['city'] ? `, ${a['city']}` : ''}`,
    status: String(l['standardStatus'] || l['lastStatus'] || l['status'] || ''),
    city: a['city'] ? String(a['city']) : undefined,
    zip: a['zip'] ? String(a['zip']).slice(0, 5) : undefined,
    subdivision: a['neighborhood'] ? String(a['neighborhood']) : undefined,
    lat: Number.isFinite(lat) && lat !== 0 ? lat : undefined,
    long: Number.isFinite(long) && long !== 0 ? long : undefined,
    beds: num(d['numBedrooms']),
    baths: num(d['numBathrooms']),
    sqft: num(d['sqft']),
    yearBuilt: num(d['yearBuilt']),
    waterfront: yes(raw['WaterfrontYN']) ?? yes(d['waterfront']),
    pool: yes(raw['PoolPrivateYN']),
    listPrice: num(l['listPrice']),
    originalPrice: num(l['originalPrice']),
    soldPrice: num(l['soldPrice']),
    concessions: num(raw['ConcessionsAmount']),
    closedDate: closed || undefined,
    updatedOn: l['updatedOn'] ? String(l['updatedOn']) : undefined,
    daysOnMarket: Number.isFinite(Number(l['daysOnMarket'])) ? Number(l['daysOnMarket']) : undefined,
  }
}

export function milesBetween(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 3958.8
  const toRad = (x: number) => (x * Math.PI) / 180
  const dLat = toRad(lat2 - lat1)
  const dLon = toRad(lon2 - lon1)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

function norm(s?: string): string {
  return (s ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

/** Core, expanded (with the reason) or not a comp. */
export function tierOf(c: Comp, s: Subject): { tier: 'core' | 'expanded'; flags: string[] } | null {
  const flags: string[] = []
  let expanded = false
  if (s.sqft && c.sqft) {
    const diff = Math.abs(c.sqft - s.sqft) / s.sqft
    if (diff > EXPANDED_SQFT_BAND) return null
    if (diff > CORE_SQFT_BAND) {
      expanded = true
      flags.push(`size ${Math.round(diff * 100)}% off`)
    }
  }
  if (s.beds && c.beds && c.beds !== s.beds) {
    if (c.beds === s.beds + 1) {
      expanded = true
      flags.push('one more bedroom')
    } else return null
  }
  return { tier: expanded ? 'expanded' : 'core', flags }
}

/** 0-100: closer, same size, same beds/baths/age and same water/pool score higher. */
export function similarity(c: Comp, s: Subject, distanceMi?: number): number {
  let score = 100
  if (distanceMi != null) score -= Math.min(25, distanceMi * 12)
  if (s.sqft && c.sqft) score -= Math.min(25, (Math.abs(c.sqft - s.sqft) / s.sqft) * 100)
  if (s.beds && c.beds) score -= Math.abs(c.beds - s.beds) * 8
  if (s.baths && c.baths) score -= Math.min(10, Math.abs(c.baths - s.baths) * 4)
  if (s.yearBuilt && c.yearBuilt) score -= Math.min(10, Math.abs(c.yearBuilt - s.yearBuilt) / 3)
  if (s.waterfront != null && c.waterfront != null && s.waterfront !== c.waterfront) score -= 15
  if (s.pool != null && c.pool != null && s.pool !== c.pool) score -= 5
  if (s.subdivision && c.subdivision && norm(s.subdivision) === norm(c.subdivision)) score += 10
  return Math.max(0, Math.min(100, Math.round(score)))
}

/**
 * Picks and orders comps for one bucket (active, under contract, sold...).
 * `radiusMi` keeps nearby homes; same-subdivision homes always count; same-city
 * homes come in only when fewer than MIN_CORE core comps are nearby.
 */
export function rankComps(
  pool: Comp[],
  s: Subject,
  opts: { radiusMi: number; max: number; trendPerMonth?: number | null; now?: Date },
): RankedComp[] {
  const now = opts.now ?? new Date()
  const seen = new Set<string>()
  const ranked: Array<RankedComp & { scope: 'subdivision' | 'radius' | 'city' }> = []
  for (const c of pool) {
    if (!c.mlsNumber || c.mlsNumber === s.mlsNumber || seen.has(c.mlsNumber)) continue
    if (norm(c.address) && norm(c.address) === norm(s.address)) continue
    seen.add(c.mlsNumber)
    const t = tierOf(c, s)
    if (!t) continue
    const distanceMi =
      s.lat != null && s.long != null && c.lat != null && c.long != null
        ? Math.round(milesBetween(s.lat, s.long, c.lat, c.long) * 100) / 100
        : undefined
    const sameSubdivision = !!s.subdivision && !!c.subdivision && norm(s.subdivision) === norm(c.subdivision)
    const inRadius = distanceMi != null && distanceMi <= opts.radiusMi
    const sameCity = !!s.city && !!c.city && norm(s.city) === norm(c.city)
    if (!sameSubdivision && !inRadius && !sameCity) continue
    const net = c.soldPrice ? c.soldPrice - (c.concessions ?? 0) : undefined
    const adjusted = net ? timeAdjust(net, c.closedDate, opts.trendPerMonth ?? null, now) : undefined
    const price = adjusted ?? c.listPrice
    ranked.push({
      ...c,
      distanceMi,
      sameSubdivision,
      tier: t.tier,
      flags: [...t.flags, ...(c.concessions ? [`$${Math.round(c.concessions).toLocaleString('en-US')} concessions netted`] : [])],
      score: similarity(c, s, distanceMi),
      pricePerSqft: price && c.sqft ? Math.round(price / c.sqft) : undefined,
      netSoldPrice: net,
      adjustedSoldPrice: adjusted,
      saleToList: c.soldPrice && c.listPrice ? Math.round((c.soldPrice / c.listPrice) * 1000) / 10 : undefined,
      scope: sameSubdivision ? 'subdivision' : inRadius ? 'radius' : 'city',
    })
  }
  // Widen step by step only while fewer than MIN_CORE comps: nearby core,
  // then nearby incl. expanded (flagged), then the same city.
  const near = ranked.filter((r) => r.scope !== 'city')
  const nearCore = near.filter((r) => r.tier === 'core')
  const use = nearCore.length >= MIN_CORE ? nearCore : near.length >= MIN_CORE ? near : ranked
  const waterOrder = (r: RankedComp) => (s.waterfront == null || r.waterfront == null ? 1 : r.waterfront === s.waterfront ? 0 : 2)
  const scopeOrder = { subdivision: 0, radius: 1, city: 2 }
  return use
    .sort(
      (a, b) =>
        scopeOrder[a.scope] - scopeOrder[b.scope] ||
        (a.tier === b.tier ? 0 : a.tier === 'core' ? -1 : 1) ||
        waterOrder(a) - waterOrder(b) ||
        b.score - a.score,
    )
    .slice(0, opts.max)
    .map(({ scope, ...r }) => ({
      ...r,
      flags: [...(scope === 'subdivision' ? ['same subdivision'] : []), ...(scope === 'city' ? ['same city, outside radius'] : []), ...r.flags],
    }))
}

export function median(values: number[]): number | undefined {
  const v = values.filter((n) => Number.isFinite(n)).sort((a, b) => a - b)
  if (!v.length) return undefined
  const mid = Math.floor(v.length / 2)
  return v.length % 2 ? v[mid] : (v[mid - 1]! + v[mid]!) / 2
}

function monthsBetween(from: Date, to: Date): number {
  return (to.getTime() - from.getTime()) / (30.4375 * 86_400_000)
}

/**
 * Monthly change of the ZIP's median sold $/sq ft (least squares over the
 * monthly medians), capped at ±1% a month. null under TREND_MIN_SALES sales
 * or with fewer than 3 months of sales.
 */
export function zipTrendPerMonth(sales: Array<{ closedDate?: string; soldPrice?: number; sqft?: number }>, now = new Date()): number | null {
  const rows = sales.filter((r) => r.closedDate && r.soldPrice && r.sqft)
  if (rows.length < TREND_MIN_SALES) return null
  const byMonth = new Map<string, number[]>()
  for (const r of rows) {
    const key = r.closedDate!.slice(0, 7)
    const list = byMonth.get(key) ?? []
    list.push(r.soldPrice! / r.sqft!)
    byMonth.set(key, list)
  }
  if (byMonth.size < 3) return null
  const points = [...byMonth.entries()].map(([m, list]) => ({
    x: -monthsBetween(new Date(`${m}-15T12:00:00Z`), now),
    y: median(list)!,
  }))
  const n = points.length
  const mx = points.reduce((a, p) => a + p.x, 0) / n
  const my = points.reduce((a, p) => a + p.y, 0) / n
  const sxx = points.reduce((a, p) => a + (p.x - mx) ** 2, 0)
  if (!sxx || !my) return null
  const slope = points.reduce((a, p) => a + (p.x - mx) * (p.y - my), 0) / sxx
  const rate = slope / my
  return Math.max(-TREND_CAP_PER_MONTH, Math.min(TREND_CAP_PER_MONTH, Math.round(rate * 10000) / 10000))
}

/** A sale moved to today's market by the monthly trend. */
export function timeAdjust(price: number, closedDate: string | undefined, ratePerMonth: number | null, now = new Date()): number {
  if (!ratePerMonth || !closedDate) return Math.round(price)
  const at = new Date(`${closedDate.slice(0, 10)}T12:00:00Z`)
  if (Number.isNaN(at.getTime())) return Math.round(price)
  const months = Math.max(0, monthsBetween(at, now))
  return Math.round(price * (1 + ratePerMonth * months))
}

/** Share of homes with a price cut and the median cut. */
export function priceCutStats(rows: Array<{ listPrice?: number; originalPrice?: number }>) {
  const cuts = rows
    .filter((r) => r.listPrice && r.originalPrice && r.listPrice < r.originalPrice)
    .map((r) => (r.originalPrice! - r.listPrice!) / r.originalPrice!)
  return {
    homes: rows.length,
    withPriceCut: cuts.length,
    sharePct: rows.length ? Math.round((cuts.length / rows.length) * 100) : null,
    medianCutPct: cuts.length ? Math.round(median(cuts)! * 1000) / 10 : null,
  }
}

/** Where the subject's $/sq ft sits among comps: percentile and plain words. */
export function pricePosition(subjectPsf: number | undefined, compPsf: number[]) {
  const list = compPsf.filter((n) => n > 0).sort((a, b) => a - b)
  if (!subjectPsf || list.length < 2) return null
  const below = list.filter((p) => p < subjectPsf).length
  const pct = Math.round((below / list.length) * 100)
  const med = median(list)!
  const diff = Math.round(((subjectPsf - med) / med) * 1000) / 10
  return {
    subjectPricePerSqft: subjectPsf,
    compMedianPricePerSqft: Math.round(med),
    diffPct: diff,
    percentile: pct,
    words:
      Math.abs(diff) < 3
        ? 'in line with the comps'
        : diff > 0
          ? `${diff}% above the comps' median $/sq ft`
          : `${Math.abs(diff)}% below the comps' median $/sq ft`,
  }
}

/** Monthly principal + interest. */
export function monthlyPayment(principal: number, annualRatePct: number, years = 30): number {
  const r = annualRatePct / 100 / 12
  const n = years * 12
  if (r <= 0) return Math.round(principal / n)
  return Math.round((principal * r) / (1 - (1 + r) ** -n))
}
