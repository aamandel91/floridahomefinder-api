/**
 * Pure sitemap row helpers: canonical path, slug dedupe, and dense paging.
 *
 * Repliers applies pageNum before we see a listing, and caps each page at
 * 100 rows. Callers must page at that size. Filters that still run afterward
 * are applied here, then kept rows are deduped and packed into sitemap pages.
 *
 * Paging is over a stable sort key, not the Repliers stream order: the
 * upstream `createdOnAsc` sort has bulk-import ties and no unique tiebreaker,
 * so offset pages can reorder between requests and emit a slug twice (or
 * skip it). Deduped rows are therefore sorted by (canonical path, mlsNumber)
 * — path is unique after dedupe, mlsNumber breaks any remaining tie — and
 * sitemap pages are slices of that one sorted list.
 */

import { maxSegmentCount } from './listingSitemapPlan.js'

export type ListingSitemapRow = {
  mlsNumber: string
  updatedOn: string | null
  /** MLS neighborhood (address.neighborhood); kept for the sold index's neighborhood stats. */
  neighborhood?: string
  /** Sold rows only. */
  soldPrice?: number
  images: string[]
  hideAddress: boolean
  address: {
    streetNumber?: string
    streetDirectionPrefix?: string
    streetDirection?: string
    streetName?: string
    streetSuffix?: string
    unitNumber?: string
    city?: string
    state?: string
    zip?: string
  }
}

/** Higher is a better public listing for a shared address slug. */
export type RankedSitemapRow = {
  row: ListingSitemapRow
  path: string
  /** 2 = Active, 1 = Coming Soon, 0 = anything else. */
  activeScore: number
  updatedAt: number
}

export function sitemapActiveScore(listing: {
  standardStatus?: unknown
  status?: unknown
}): number {
  const standard = typeof listing.standardStatus === 'string' ? listing.standardStatus : ''
  if (standard === 'Active') return 2
  if (standard === 'Coming Soon') return 1
  if (standard) return 0
  return listing.status === 'A' ? 2 : 0
}

function normalizeUnitNumber(unitNumber?: string): string {
  return (unitNumber || '')
    .trim()
    .replace(/^(?:#|apt|apartment|unit)\s*/i, '')
    .trim()
}

/**
 * Strip the guest-scrub placeholder before slugifying, mirroring the
 * frontend page formatter (`getSeoUrl` → `sanitizeScrubbed`). Without this,
 * a scrubbed field would leak a "scrubbed" token into the sitemap slug and
 * the page would canonicalize to a different URL (a 308).
 */
const SCRUBBED_TOKEN = '!scrubbed!'

function cleanSlugField(value?: string): string | undefined {
  if (!value) return undefined
  const cleaned = value.replaceAll(SCRUBBED_TOKEN, '').trim()
  return cleaned || undefined
}

/**
 * Same address slug as the frontend `generateStaticPropertyUrl`.
 * Hidden-address listings have no sitemap path: their legacy
 * `/listing/<mlsNumber>` URL redirects to `/property/<mlsNumber>`, which is
 * noindex, so they are excluded from the sitemap entirely.
 */
export function listingSitemapPath(row: ListingSitemapRow): string | null {
  if (row.hideAddress) return null
  const address = {
    streetNumber: cleanSlugField(row.address.streetNumber),
    streetDirectionPrefix: cleanSlugField(row.address.streetDirectionPrefix),
    streetDirection: cleanSlugField(row.address.streetDirection),
    streetName: cleanSlugField(row.address.streetName),
    streetSuffix: cleanSlugField(row.address.streetSuffix),
    unitNumber: cleanSlugField(row.address.unitNumber),
    city: cleanSlugField(row.address.city),
    state: cleanSlugField(row.address.state),
    zip: cleanSlugField(row.address.zip),
  }
  const present = [address.streetNumber || address.streetName, address.city, address.state, address.zip].filter(
    Boolean,
  )
  if (present.length < 3) return null

  // SEO-21: skip suffix/directional already in streetName ("Congress Ave" + Ave,
  // "Haga Run" + Run). Also collapse "Run Run" and strip suffix tokens from units.
  const SUFFIX: Record<string, string> = {
    avenue: 'ave', ave: 'ave', street: 'st', st: 'st', road: 'rd', rd: 'rd',
    drive: 'dr', dr: 'dr', boulevard: 'blvd', blvd: 'blvd', lane: 'ln', ln: 'ln',
    court: 'ct', ct: 'ct', circle: 'cir', cir: 'cir', terrace: 'ter', ter: 'ter',
    trail: 'trl', trl: 'trl', highway: 'hwy', hwy: 'hwy', parkway: 'pkwy',
    pkwy: 'pkwy', place: 'pl', pl: 'pl', way: 'way', run: 'run', loop: 'loop',
  }
  const DIR: Record<string, string> = {
    n: 'n', north: 'n', s: 's', south: 's', e: 'e', east: 'e', w: 'w', west: 'w',
    ne: 'ne', northeast: 'ne', nw: 'nw', northwest: 'nw',
    se: 'se', southeast: 'se', sw: 'sw', southwest: 'sw',
  }
  const rawNameTokens = (address.streetName || '').trim().split(/\s+/).filter(Boolean)
  while (
    rawNameTokens.length >= 2 &&
    SUFFIX[rawNameTokens[rawNameTokens.length - 1]!.toLowerCase()] &&
    rawNameTokens[rawNameTokens.length - 1]!.toLowerCase() ===
      rawNameTokens[rawNameTokens.length - 2]!.toLowerCase()
  ) {
    rawNameTokens.pop()
  }
  const collapsedStreetName = rawNameTokens.length ? rawNameTokens.join(' ') : address.streetName
  const nameTokens = (collapsedStreetName || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  const suffix =
    address.streetSuffix &&
    SUFFIX[nameTokens[nameTokens.length - 1] || ''] ===
      SUFFIX[(address.streetSuffix || '').toLowerCase()]
      ? undefined
      : address.streetSuffix
  const rawDirection = address.streetDirectionPrefix || address.streetDirection || ''
  const direction =
    rawDirection &&
    (DIR[nameTokens[0] || ''] === DIR[rawDirection.toLowerCase()] ||
      DIR[nameTokens[nameTokens.length - 1] || ''] === DIR[rawDirection.toLowerCase()])
      ? ''
      : rawDirection
  let unitNumber = normalizeUnitNumber(address.unitNumber)
  const unitParts = unitNumber.split(/[\s#]+/).filter(Boolean)
  const unitFirst = (unitParts[0] || '').toLowerCase()
  const suffixCanon =
    SUFFIX[(suffix || address.streetSuffix || '').toLowerCase()] ||
    SUFFIX[nameTokens[nameTokens.length - 1] || '']
  if (unitFirst && SUFFIX[unitFirst] && SUFFIX[unitFirst] === suffixCanon) {
    unitNumber = unitParts.length > 1 ? unitParts.slice(1).join(' ') : ''
  }
  const street = [
    address.streetNumber,
    direction || undefined,
    collapsedStreetName,
    suffix,
    unitNumber && unitNumber !== address.streetNumber ? unitNumber : undefined,
  ]
    .filter(Boolean)
    .join('-')
  const slug = [street, address.city, address.state, address.zip]
    .filter(Boolean)
    .join('-')
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
  if (!slug) return null
  return `/homes/${slug}`
}

function compareRank(a: RankedSitemapRow, b: RankedSitemapRow): number {
  if (a.activeScore !== b.activeScore) return a.activeScore - b.activeScore
  if (a.updatedAt !== b.updatedAt) return a.updatedAt - b.updatedAt
  return a.row.mlsNumber.localeCompare(b.row.mlsNumber)
}

/**
 * One row per canonical path. An Active listing replaces a Coming Soon (or
 * older) row that already occupies that path, in the original slot, so the
 * same URL cannot land on two sitemap pages.
 */
export function dedupeSitemapRows(items: RankedSitemapRow[]): ListingSitemapRow[] {
  const kept: RankedSitemapRow[] = []
  const index = new Map<string, number>()
  for (const item of items) {
    if (!item.path) continue
    const prevIndex = index.get(item.path)
    if (prevIndex == null) {
      index.set(item.path, kept.length)
      kept.push(item)
      continue
    }
    const prev = kept[prevIndex]
    if (prev && compareRank(item, prev) > 0) kept[prevIndex] = item
  }
  return kept.map((item) => item.row)
}

function compareCodepoints(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

/**
 * Stable sort key for sitemap paging: canonical path, then mlsNumber.
 * Codepoint comparison (not localeCompare) so the order is identical on
 * every process and machine.
 */
export function compareSitemapRowsStable(a: ListingSitemapRow, b: ListingSitemapRow): number {
  const pathA = listingSitemapPath(a) ?? ''
  const pathB = listingSitemapPath(b) ?? ''
  if (pathA !== pathB) return compareCodepoints(pathA, pathB)
  return compareCodepoints(a.mlsNumber, b.mlsNumber)
}

/** New array sorted by the stable key, regardless of upstream fetch order. */
export function sortSitemapRowsStable(rows: ListingSitemapRow[]): ListingSitemapRow[] {
  return [...rows].sort(compareSitemapRowsStable)
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length)
  if (items.length === 0) return results
  let next = 0
  const workers = Math.max(1, Math.min(concurrency, items.length))
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (next < items.length) {
        const index = next++
        const item = items[index]
        if (item === undefined) continue
        results[index] = await worker(item, index)
      }
    }),
  )
  return results
}

/**
 * Read every Repliers page of every segment, then dedupe. `pageSize` is the
 * Repliers page size (and the sitemap page size). Segment counts must already
 * use the same filters as `fetchPage`, otherwise this walks the unfiltered set.
 */
export async function collectSitemapRows(
  segments: Array<{ count: number }>,
  pageSize: number,
  fetchPage: (segmentIndex: number, pageNum: number) => Promise<RankedSitemapRow[]>,
  concurrency = 4,
): Promise<ListingSitemapRow[]> {
  const size = Math.max(1, Math.floor(pageSize) || 1)
  const pageCap = Math.max(1, Math.ceil(maxSegmentCount(size) / size))
  const jobs: Array<{ segmentIndex: number; pageNum: number }> = []
  segments.forEach((segment, segmentIndex) => {
    if (segment.count <= 0) return
    const pages = Math.min(pageCap, Math.max(1, Math.ceil(segment.count / size)))
    for (let pageNum = 1; pageNum <= pages; pageNum++) jobs.push({ segmentIndex, pageNum })
  })

  const batches = await mapPool(jobs, concurrency, (job) => fetchPage(job.segmentIndex, job.pageNum))
  // Global dedupe (slug twins may sit on different upstream pages), then the
  // stable sort that sitemap pages are sliced from.
  return sortSitemapRowsStable(dedupeSitemapRows(batches.flat()))
}

/**
 * Sitemap lastmod source. A closed sale uses its sale date: the MLS keeps
 * re-touching old records (updatedOn moves years after the sale), and a
 * moving lastmod makes Google recrawl sold pages that did not change.
 * Active listings keep updatedOn (price and status changes).
 */
export function sitemapLastmod(listing: { soldDate?: unknown; updatedOn?: unknown }): unknown {
  return listing.soldDate || listing.updatedOn
}
