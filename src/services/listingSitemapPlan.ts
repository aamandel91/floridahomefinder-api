import { RplStandardStatus } from '../types/repliers.js'
/**
 * Split the active listing inventory into Repliers queries that can actually
 * be paged.
 *
 * A single search stops returning rows once pageNum × resultsPerPage reaches
 * about 10,000 (and the public /listings/search route stops even earlier, at
 * the 2,500-result inquiry cap). The sitemap index was using the full count
 * (~99k) while child pages past that window came back empty.
 *
 * Each segment stays inside the window. Small cities (and zips) are packed
 * together so one sitemap page is still one Repliers request.
 */

export const REPLIERS_RESULT_WINDOW = 10_000
const PRICE_CEILING = 100_000_000

export type SegmentFilter = {
  boardId: number
  /** Packed city names. Mutually exclusive with `city` in practice. */
  cities?: string[]
  /** Single city, set when a city was split by zip or price. */
  city?: string
  zips?: string[]
  minPrice?: number
  maxPrice?: number
}

export type ListingSitemapSegment = SegmentFilter & { count: number }

export type AggregateBucket = { key: string; count: number }

/**
 * Largest count we will page inside one filter.
 * Stays strictly under Repliers' result window for the given page size.
 */
export function maxSegmentCount(pageSize: number, window = REPLIERS_RESULT_WINDOW): number {
  const size = Math.max(1, Math.floor(pageSize))
  const pages = Math.max(1, Math.floor((window - 1) / size))
  return pages * size
}

export function sitemapPageCount(segments: ListingSitemapSegment[], pageSize: number): number {
  const size = Math.max(1, pageSize)
  return segments.reduce((sum, segment) => {
    if (segment.count <= 0) return sum
    return sum + Math.ceil(segment.count / size)
  }, 0)
}

export function locateSitemapPage(
  segments: ListingSitemapSegment[],
  page: number,
  pageSize: number,
): { segment: ListingSitemapSegment; pageInSegment: number } | null {
  if (page < 1) return null
  const size = Math.max(1, pageSize)
  let remaining = page
  for (const segment of segments) {
    if (segment.count <= 0) continue
    const pages = Math.ceil(segment.count / size)
    if (remaining <= pages) {
      return { segment, pageInSegment: remaining }
    }
    remaining -= pages
  }
  return null
}

/**
 * Greedy first-fit, largest buckets first, so groups stay deterministic and
 * never exceed `max`.
 */
export function packByCount<T extends { count: number }>(items: T[], max: number): T[][] {
  const sorted = [...items].sort((a, b) => b.count - a.count)
  const groups: Array<{ items: T[]; count: number }> = []
  for (const item of sorted) {
    if (item.count > max) {
      groups.push({ items: [item], count: item.count })
      continue
    }
    const fit = groups.find((group) => group.count + item.count <= max)
    if (fit) {
      fit.items.push(item)
      fit.count += item.count
    } else {
      groups.push({ items: [item], count: item.count })
    }
  }
  return groups.map((group) => group.items)
}

function copyFilter(filter: SegmentFilter): SegmentFilter {
  const next: SegmentFilter = { boardId: filter.boardId }
  if (filter.cities?.length) next.cities = [...filter.cities]
  if (filter.city) next.city = filter.city
  if (filter.zips?.length) next.zips = [...filter.zips]
  if (filter.minPrice != null) next.minPrice = filter.minPrice
  if (filter.maxPrice != null) next.maxPrice = filter.maxPrice
  return next
}

function withPrice(
  filter: SegmentFilter,
  minPrice: number | undefined,
  maxPrice: number | undefined,
): SegmentFilter {
  const next = copyFilter(filter)
  if (minPrice != null && minPrice > 0) next.minPrice = minPrice
  else delete next.minPrice
  if (maxPrice != null) next.maxPrice = maxPrice
  else delete next.maxPrice
  return next
}

/**
 * Binary-split a segment on list price until each piece fits in the window.
 * A $1-wide band that is still too big is capped at the window (cannot be
 * paged further).
 */
export async function splitSegmentByPrice(
  filter: SegmentFilter,
  count: number,
  countFn: (filter: SegmentFilter) => Promise<number>,
  max: number,
  depth = 0,
): Promise<ListingSitemapSegment[]> {
  if (count <= 0) return []
  if (count <= max || depth > 40) return [{ ...copyFilter(filter), count: Math.min(count, max) }]

  const min = filter.minPrice ?? 0
  const maxPrice = filter.maxPrice ?? PRICE_CEILING
  if (maxPrice - min <= 1) {
    return [{ ...copyFilter(filter), count: Math.min(count, max) }]
  }

  const mid = min + Math.floor((maxPrice - min) / 2)
  const left = withPrice(filter, min > 0 ? min : undefined, mid)
  const rightMax = maxPrice < PRICE_CEILING ? maxPrice : undefined
  const right = withPrice(filter, mid + 1, rightMax)

  const [leftCount, rightCount] = await Promise.all([countFn(left), countFn(right)])
  const parts: ListingSitemapSegment[] = []
  if (leftCount > 0) {
    parts.push(...(await splitSegmentByPrice(left, leftCount, countFn, max, depth + 1)))
  }
  if (rightCount > 0) {
    parts.push(...(await splitSegmentByPrice(right, rightCount, countFn, max, depth + 1)))
  }
  if (parts.length === 0) return [{ ...copyFilter(filter), count: Math.min(count, max) }]
  return parts
}

function segmentSortKey(segment: ListingSitemapSegment): string {
  const cities = [...(segment.cities ?? (segment.city ? [segment.city] : []))].sort().join(',')
  const zips = [...(segment.zips ?? [])].sort().join(',')
  return [segment.boardId, cities, zips, segment.minPrice ?? '', segment.maxPrice ?? ''].join('|')
}

async function pushPacked(
  segments: ListingSitemapSegment[],
  groups: AggregateBucket[][],
  toFilter: (group: AggregateBucket[]) => SegmentFilter,
  countFn: (filter: SegmentFilter) => Promise<number>,
  max: number,
): Promise<void> {
  for (const group of groups) {
    const filter = toFilter(group)
    const summed = group.reduce((sum, item) => sum + item.count, 0)
    const exact = group.length === 1 ? summed : await countFn(filter)
    if (exact <= 0) continue
    if (exact <= max) {
      segments.push({ ...filter, count: exact })
      continue
    }
    segments.push(...(await splitSegmentByPrice(filter, exact, countFn, max)))
  }
}

/**
 * Build pageable segments for every board.
 * `aggregate` / `count` use the same status and geography filters as the
 * page fetch so the plan matches the rows.
 */
export async function partitionListingSitemap(args: {
  boardIds: number[]
  segmentMax: number
  aggregate: (field: 'city' | 'zip', filter: SegmentFilter) => Promise<AggregateBucket[]>
  count: (filter: SegmentFilter) => Promise<number>
}): Promise<ListingSitemapSegment[]> {
  const { boardIds, segmentMax, aggregate, count } = args
  const segments: ListingSitemapSegment[] = []

  for (const boardId of boardIds) {
    const [cities, total] = await Promise.all([
      aggregate('city', { boardId }),
      count({ boardId }),
    ])
    const citySum = cities.reduce((sum, city) => sum + city.count, 0)
    // City buckets can miss listings with a blank city. When they don't match
    // the search total, page the whole board by price so nothing is dropped.
    const cityCoverage = total > 0 ? citySum / total : 0
    if (cities.length === 0 || cityCoverage < 0.98 || cityCoverage > 1.02) {
      segments.push(...(await splitSegmentByPrice({ boardId }, total, count, segmentMax)))
      continue
    }

    const smallCities: AggregateBucket[] = []
    for (const city of cities) {
      if (city.count <= segmentMax) {
        smallCities.push(city)
        continue
      }

      const zips = await aggregate('zip', { boardId, city: city.key })
      if (zips.length === 0) {
        const exact = await count({ boardId, city: city.key })
        segments.push(
          ...(await splitSegmentByPrice({ boardId, city: city.key }, exact || city.count, count, segmentMax)),
        )
        continue
      }

      const smallZips: AggregateBucket[] = []
      for (const zip of zips) {
        if (zip.count <= segmentMax) {
          smallZips.push(zip)
          continue
        }
        const filter: SegmentFilter = { boardId, city: city.key, zips: [zip.key] }
        const exact = await count(filter)
        segments.push(...(await splitSegmentByPrice(filter, exact || zip.count, count, segmentMax)))
      }

      await pushPacked(
        segments,
        packByCount(smallZips, segmentMax),
        (group) => ({
          boardId,
          city: city.key,
          zips: group.map((zip) => zip.key).sort(),
        }),
        count,
        segmentMax,
      )
    }

    await pushPacked(
      segments,
      packByCount(smallCities, segmentMax),
      (group) => ({
        boardId,
        cities: group.map((city) => city.key).sort(),
      }),
      count,
      segmentMax,
    )
  }

  segments.sort((a, b) => segmentSortKey(a).localeCompare(segmentSortKey(b)))
  return segments
}

const ACTIVE_STATUSES = [RplStandardStatus.Active, RplStandardStatus.ComingSoon]
/**
 * Sold sitemap window: sales closed in the last 3 years (Andy asked for more
 * than 12 months on 2026-12-13). About 265k South Florida sales, a daily
 * ~2,700-call Repliers walk; 5 years (~475k) is too heavy for one walk.
 */
const SOLD_WINDOW_YEARS = 3

/**
 * Status filter for one sitemap: Active + Coming Soon, or Closed within the
 * sold window. Sold pages keep their /homes/ URL (see propertyPageScoring).
 */
export function sitemapStatusParams(sold: boolean, now = new Date()): Record<string, unknown> {
  if (!sold) return { standardStatus: ACTIVE_STATUSES }
  const since = new Date(now)
  since.setUTCFullYear(since.getUTCFullYear() - SOLD_WINDOW_YEARS)
  return {
    standardStatus: [RplStandardStatus.Closed],
    minSoldDate: since.toISOString().slice(0, 10),
  }
}
