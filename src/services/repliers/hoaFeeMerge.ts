/**
 * Merges the two halves of a Max HOA search (hoaFeeFilter): homes with no fee
 * and homes whose fee is within the cap. The halves never share a listing
 * (fee missing/0 vs fee ≥ 1), so counts add up and listings interleave by the
 * requested sort.
 */

type Listing = Record<string, any>
export type SearchResponse = Record<string, any> & {
  count?: number
  numPages?: number
  page?: number
  pageSize?: number
  listings?: Listing[]
}

/** Rows a page needs from each half to be exact; deeper pages approximate. */
export const HOA_MERGE_WINDOW = 500

const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : parseFloat(String(v ?? ''))
  return Number.isFinite(n) ? n : null
}
const time = (v: unknown): number | null => {
  if (!v) return null
  const t = Date.parse(String(v))
  return Number.isFinite(t) ? t : null
}

const SORT_KEYS: Record<string, (l: Listing) => number | null> = {
  listPrice: (l) => num(l.listPrice),
  soldPrice: (l) => num(l.soldPrice),
  soldDate: (l) => time(l.soldDate),
  createdOn: (l) =>
    time(l.timestamps?.listingEntryDate) ?? time(l.listDate),
  updatedOn: (l) => time(l.timestamps?.listingUpdated) ?? time(l.updatedOn),
  listDate: (l) => time(l.listDate),
  sqft: (l) => num(l.details?.sqft),
  lotSize: (l) => num(l.lot?.squareFeet) ?? num(l.lot?.acres),
  beds: (l) => num(l.details?.numBedrooms),
  baths: (l) => num(l.details?.numBathrooms),
  daysOnMarket: (l) => num(l.daysOnMarket),
}

/**
 * Comparator for a Repliers sortBy such as listPriceDesc. Missing values sort
 * last. Unknown sorts return null and the halves are interleaved instead.
 */
export const sortComparator = (
  sortBy: unknown,
): ((a: Listing, b: Listing) => number) | null => {
  const m = /^(.*?)(Asc|Desc)$/.exec(String(sortBy ?? ''))
  if (!m) return null
  const key = SORT_KEYS[m[1]]
  if (!key) return null
  const dir = m[2] === 'Asc' ? 1 : -1
  return (a, b) => {
    const x = key(a)
    const y = key(b)
    if (x == null && y == null) return 0
    if (x == null) return 1
    if (y == null) return -1
    return (x - y) * dir
  }
}

/** Two already-sorted lists merged into one, keeping each list's order. */
export const mergeSorted = (
  a: Listing[],
  b: Listing[],
  cmp: ((x: Listing, y: Listing) => number) | null,
): Listing[] => {
  const out: Listing[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (j >= b.length) out.push(a[i++])
    else if (i >= a.length) out.push(b[j++])
    else if (cmp) out.push(cmp(a[i], b[j]) <= 0 ? a[i++] : b[j++])
    else out.push((i + j) % 2 === 0 ? a[i++] : b[j++])
  }
  return out
}

const STAT_MIN = new Set(['min'])
const STAT_MAX = new Set(['max'])

/** Aggregates and statistics: sum counts, keep min/max, concat arrays. */
export const mergeTree = (a: unknown, b: unknown): unknown => {
  if (a == null) return b
  if (b == null) return a
  if (Array.isArray(a) && Array.isArray(b)) return [...a, ...b]
  if (typeof a === 'number' && typeof b === 'number') return a + b
  if (typeof a === 'object' && typeof b === 'object') {
    const out: Record<string, unknown> = { ...(a as object) }
    for (const [k, v] of Object.entries(b as object)) {
      const left = (a as Record<string, unknown>)[k]
      if (STAT_MIN.has(k) && typeof left === 'number' && typeof v === 'number')
        out[k] = Math.min(left, v)
      else if (STAT_MAX.has(k) && typeof left === 'number' && typeof v === 'number')
        out[k] = Math.max(left, v)
      else if (['avg', 'med'].includes(k)) out[k] = left ?? v
      else out[k] = mergeTree(left, v)
    }
    return out
  }
  return a
}

/** Page `page` of size `size` from the merged halves. */
export const mergeHoaResults = (
  noFee: SearchResponse,
  fee: SearchResponse,
  opts: { page: number; size: number; sortBy?: unknown; offsets?: [number, number] },
): SearchResponse => {
  const count = (noFee.count ?? 0) + (fee.count ?? 0)
  const merged: SearchResponse = {
    ...fee,
    ...noFee,
    count,
    page: opts.page,
    pageSize: opts.size,
    numPages: Math.ceil(count / Math.max(1, opts.size)),
  }
  if (noFee.aggregates || fee.aggregates)
    merged.aggregates = mergeTree(noFee.aggregates, fee.aggregates)
  if (noFee.statistics || fee.statistics)
    merged.statistics = mergeTree(noFee.statistics, fee.statistics)
  if (noFee.listings || fee.listings) {
    const all = mergeSorted(
      noFee.listings ?? [],
      fee.listings ?? [],
      sortComparator(opts.sortBy),
    )
    // Exact window: both halves start at row 0. Deep pages: each half starts
    // at its share of the offset, so the page is close but not exact.
    const [skipA, skipB] = opts.offsets ?? [0, 0]
    const start = (opts.page - 1) * opts.size - skipA - skipB
    merged.listings = all.slice(Math.max(0, start), Math.max(0, start) + opts.size)
  }
  return merged
}
