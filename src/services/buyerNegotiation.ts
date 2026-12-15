/**
 * Buyer "room to negotiate" stats: how far closed sales landed from the
 * first asking price, days on market counted across relists, how buyers
 * paid, and the same by starting-price band.
 *
 * Aggregates only. No single sale is ever returned, because the MLS rules
 * the site follows allow area statistics but not per-listing detail for
 * off-market homes.
 */

export interface NegotiationSale {
  mlsNumber: string
  soldPrice: number
  /** First asking price of this listing (MLS OriginalListPrice). */
  firstPrice: number
  /** Days on market, counted across relists when the MLS reports it. */
  dom: number | null
}

export interface NegotiationBand {
  label: string
  minPrice: number
  maxPrice: number | null
  sales: number
  /** Median of sold price ÷ first asking price × 100, one decimal. */
  medianSaleToFirstPct: number | null
  medianDom: number | null
}

export interface FinancingShare {
  key: 'cash' | 'conventional' | 'fha' | 'va' | 'other'
  label: string
  count: number
  pct: number
}

export interface BuyerNegotiationStats {
  scopeLabel: string
  /** First and last closing month covered, YYYY-MM. */
  fromMonth: string
  toMonth: string
  /** Closed sales analyzed (board copies of one MLS number counted once). */
  salesCount: number
  /** True when a busy month had more sales than were read, so counts are a sample. */
  sampled: boolean
  soldBelowFirstAskPct: number | null
  medianSaleToFirstPct: number | null
  medianDom: number | null
  financing: { total: number; shares: FinancingShare[] }
  bands: NegotiationBand[]
  updatedAt: string
}

export const NEGOTIATION_BANDS: { label: string; minPrice: number; maxPrice: number | null }[] = [
  { label: 'Under $400K', minPrice: 0, maxPrice: 400_000 },
  { label: '$400K to $700K', minPrice: 400_000, maxPrice: 700_000 },
  { label: '$700K to $1M', minPrice: 700_000, maxPrice: 1_000_000 },
  { label: '$1M to $2M', minPrice: 1_000_000, maxPrice: 2_000_000 },
  { label: '$2M and up', minPrice: 2_000_000, maxPrice: null },
]

/** A band is shown only with at least this many sales. */
export const MIN_BAND_SALES = 5

const FINANCING_LABELS: Record<Exclude<FinancingShare['key'], 'other'>, string> = {
  cash: 'Cash',
  conventional: 'Conventional loan',
  fha: 'FHA loan',
  va: 'VA loan',
}

function num(v: unknown): number | null {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : Number(String(v).replace(/[$,]/g, ''))
  return Number.isFinite(n) ? n : null
}

export function median(values: number[]): number | null {
  if (!values.length) return null
  const s = [...values].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

/**
 * One Repliers listing row → a sale, or null when the prices are missing or
 * implausible (a sold price under 30% or over 200% of the first asking price
 * is a data-entry error, not a negotiation).
 */
export function toNegotiationSale(row: Record<string, unknown>): NegotiationSale | null {
  const raw = (row.raw ?? {}) as Record<string, unknown>
  const mlsNumber = String(row.mlsNumber ?? '')
  const soldPrice = num(row.soldPrice) ?? num(raw.ClosePrice)
  const firstPrice =
    num(raw.OriginalListPrice) ?? num(row.originalPrice) ?? num(row.listPrice)
  if (!mlsNumber || !soldPrice || !firstPrice || soldPrice <= 0 || firstPrice <= 0) return null
  const ratio = soldPrice / firstPrice
  if (ratio < 0.3 || ratio > 2) return null
  // CumulativeDaysOnMarket spans relists; DaysOnMarket is this listing only.
  const domValues = [num(raw.CumulativeDaysOnMarket), num(row.daysOnMarket)].filter(
    (n): n is number => n != null && n >= 0,
  )
  return {
    mlsNumber,
    soldPrice,
    firstPrice,
    dom: domValues.length ? Math.max(...domValues) : null,
  }
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

function salesSummary(sales: NegotiationSale[]) {
  const ratios = sales.map((s) => (s.soldPrice / s.firstPrice) * 100)
  const doms = sales.map((s) => s.dom).filter((d): d is number => d != null)
  const med = median(ratios)
  const medDom = median(doms)
  return {
    medianSaleToFirstPct: med == null ? null : round1(med),
    medianDom: medDom == null ? null : Math.round(medDom),
  }
}

/** Repliers aggregates.raw.BuyerFinancing → five buyer-friendly buckets. */
export function financingShares(counts: Record<string, number> | undefined): {
  total: number
  shares: FinancingShare[]
} {
  const buckets: Record<FinancingShare['key'], number> = {
    cash: 0,
    conventional: 0,
    fha: 0,
    va: 0,
    other: 0,
  }
  for (const [name, count] of Object.entries(counts ?? {})) {
    if (!Number.isFinite(count) || count <= 0) continue
    const key = name.trim().toLowerCase()
    if (key in FINANCING_LABELS) buckets[key as keyof typeof FINANCING_LABELS] += count
    else buckets.other += count
  }
  const total = Object.values(buckets).reduce((a, b) => a + b, 0)
  const shares: FinancingShare[] = (Object.keys(buckets) as FinancingShare['key'][])
    .filter((key) => buckets[key] > 0)
    .map((key) => ({
      key,
      label: key === 'other' ? 'Other (private, seller, 1031)' : FINANCING_LABELS[key],
      count: buckets[key],
      pct: Math.round((buckets[key] / total) * 100),
    }))
  return { total, shares }
}

export function summarizeNegotiation(input: {
  scopeLabel: string
  fromMonth: string
  toMonth: string
  rows: Record<string, unknown>[]
  sampled: boolean
  financingCounts: Record<string, number> | undefined
  now?: Date
}): BuyerNegotiationStats {
  // The same MLS number arrives once per board (175 and 177). Count it once.
  const byMls = new Map<string, NegotiationSale>()
  for (const row of input.rows) {
    const sale = toNegotiationSale(row)
    if (sale && !byMls.has(sale.mlsNumber)) byMls.set(sale.mlsNumber, sale)
  }
  const sales = [...byMls.values()]
  const below = sales.filter((s) => s.soldPrice < s.firstPrice).length
  const overall = salesSummary(sales)

  const bands: NegotiationBand[] = []
  for (const band of NEGOTIATION_BANDS) {
    const inBand = sales.filter(
      (s) => s.firstPrice >= band.minPrice && (band.maxPrice == null || s.firstPrice < band.maxPrice),
    )
    if (inBand.length < MIN_BAND_SALES) continue
    bands.push({ ...band, sales: inBand.length, ...salesSummary(inBand) })
  }

  return {
    scopeLabel: input.scopeLabel,
    fromMonth: input.fromMonth,
    toMonth: input.toMonth,
    salesCount: sales.length,
    sampled: input.sampled,
    soldBelowFirstAskPct: sales.length ? Math.round((below / sales.length) * 100) : null,
    medianSaleToFirstPct: overall.medianSaleToFirstPct,
    medianDom: overall.medianDom,
    financing: financingShares(input.financingCounts),
    bands,
    updatedAt: (input.now ?? new Date()).toISOString(),
  }
}
