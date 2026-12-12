/**
 * Club market numbers from the same homes the club listings endpoint shows.
 *
 * One active search and one sold search (paged only when a club has more than
 * 100 rows). Both go through listingsService, so a club page that already
 * loaded active listings shares that Redis entry instead of calling Repliers
 * again. Extra pages are cached with the search, and the finished dashboard
 * is cached by StatsService.
 */
import {
  effectiveClubBoundary,
  filterListingsToClubBoundary,
  resolveClubExcludeBoundary,
} from './clubBoundary.js'
import {
  excludeNeighborhoodPatterns,
  excludeZips,
  withCorrectedNeighborhoods,
} from './clubListingCorrections.js'
import { dedupeListingsByAddress } from './listingAddressDedup.js'
import { isClubHomeListing, withClubSaleHomeClassFilters } from './clubHomeInventory.js'

const PAGE_SIZE = 100
/** Paged sweep cap — matches club listings pin sweep (clubs >300 actives are rare). */
const MAX_ACTIVE_PAGES = 4
/** 24 months of closings. Page 2+ is cached, not repeated on every page view. */
const MAX_SOLD_PAGES = 4

export interface ClubMarketClub {
  slug: string
  boundary?: unknown
  excludeBoundary?: unknown
  repliersFilters?: {
    map?: unknown
    neighborhood?: string[] | null
    city?: string[] | null
    area?: string[] | null
    zip?: string[] | null
  } | null
}

export interface ClubMarketTimelineMonth {
  month: string
  newListings: number | null
  soldCount: number | null
  medianSoldPrice: number | null
  avgDom: number | null
  soldPriceSqft: number | null
}

export interface ClubMarketComputation {
  activeCount: number
  medianListPrice: number | null
  avgListPsf: number | null
  sold12: number
  soldPrior12: number
  medianSold: number | null
  medianSoldPrior: number | null
  avgDom: number | null
  avgDomPrior: number | null
  avgSoldPsf: number | null
  avgSoldPsfPrior: number | null
  dollarVolume: number | null
  dollarVolumePrior: number | null
  saleToList: number | null
  aboveAskingPct: number | null
  belowAskingPct: number | null
  newListings: number
  newListingsPrior: number
  soldPerMonth: number | null
  soldPerMonthPrior: number | null
  moi: number | null
  moiPrior: number | null
  absorption: number | null
  absorptionPrior: number | null
  priceTrend: number | null
  priceTrendPrior: number | null
  timeline: ClubMarketTimelineMonth[]
}

type Row = Record<string, unknown>

export async function loadClubMarketInventory(club: ClubMarketClub): Promise<{
  active: Row[]
  sold: Row[]
}> {
  const { listingsService } = await import('../services/instances.js')
  const { buildRepliersParams, isClubListingRow } = await import('../routes/clubs.js')

  const boundary = effectiveClubBoundary(club) as [number, number][][] | undefined
  const filters = withClubSaleHomeClassFilters(
    withCorrectedNeighborhoods(club.slug, {
      ...(club.repliersFilters ?? {}),
    }) as Record<string, unknown>,
  )
  const postFilter = {
    boundary,
    excludeBoundary: resolveClubExcludeBoundary(club),
    excludeNeighborhoods: excludeNeighborhoodPatterns(club.slug),
    excludeZips: excludeZips(club.slug),
  }

  const search = (params: Record<string, unknown>) =>
    listingsService.search(params as never) as Promise<{
      listings?: Row[]
      numPages?: number
    }>

  const collect = async (
    listingStatus: 'active' | 'sold',
    maxPages: number,
    extra?: Record<string, unknown>,
  ): Promise<Row[]> => {
    const base = {
      ...buildRepliersParams(
        { ...filters, listingStatus },
        { resultsPerPage: PAGE_SIZE, boundary },
      ),
      ...extra,
    }
    const rows: Row[] = []
    let page = 1
    let numPages = 1
    while (page <= numPages && page <= maxPages) {
      const result = await search(page === 1 ? base : { ...base, pageNum: page })
      const batch = result?.listings ?? []
      numPages = Number(result?.numPages ?? 1) || 1
      if (!batch.length) break
      const filtered = filterListingsToClubBoundary(batch, postFilter)
      for (const row of filtered.listings) {
        if (
          isClubListingRow(row, listingStatus) &&
          isClubHomeListing(row)
        ) {
          rows.push(row)
        }
      }
      page += 1
    }
    return dedupeListingsByAddress(rows)
  }

  // Same sold query as /clubs/slug/:slug/listings?listingStatus=sold (no date
  // filter). The 12- and 24-month windows are applied in computeClubMarket.
  const [active, sold] = await Promise.all([
    collect('active', MAX_ACTIVE_PAGES),
    collect('sold', MAX_SOLD_PAGES),
  ])
  return { active, sold }
}

export function computeClubMarket(input: {
  active: Row[]
  sold: Row[]
  now?: Date
}): ClubMarketComputation {
  const now = input.now ?? new Date()
  const currentStart = addDays(now, -365)
  const priorStart = addDays(now, -730)
  const newCurrentStart = addDays(now, -30)
  const newPriorStart = addDays(now, -60)

  const active = input.active
  const soldCurrent = input.sold.filter((row) => inRange(closedAt(row), currentStart, now))
  const soldPrior = input.sold.filter((row) => inRange(closedAt(row), priorStart, currentStart))

  const listPrices = nums(active.map((row) => money(row.listPrice)))
  const medianList = median(listPrices)
  const avgListPsf = average(positive(active.map(listPsf)))

  const soldPrices = nums(soldCurrent.map((row) => money(row.soldPrice)))
  const soldPricesPrior = nums(soldPrior.map((row) => money(row.soldPrice)))
  const medianSold = median(soldPrices)
  const medianSoldPrior = median(soldPricesPrior)
  const doms = nums(soldCurrent.map((row) => cumulativeDom(row)))
  const domsPrior = nums(soldPrior.map((row) => cumulativeDom(row)))

  let above = 0
  let below = 0
  let compared = 0
  const saleToListRatios: number[] = []
  for (const row of soldCurrent) {
    const soldPrice = money(row.soldPrice)
    const listPrice = money(row.listPrice)
    if (soldPrice == null || listPrice == null || listPrice <= 0 || soldPrice <= 0) continue
    compared += 1
    saleToListRatios.push((soldPrice / listPrice) * 100)
    if (soldPrice > listPrice) above += 1
    else if (soldPrice < listPrice) below += 1
  }
  const saleToList = saleToListRatios.length ? round1(average(saleToListRatios)!) : null

  const newKeys = new Set<string>()
  const newPriorKeys = new Set<string>()
  for (const row of [...active, ...input.sold]) {
    const listed = listedAt(row)
    if (!listed) continue
    const key = String(row.mlsNumber ?? '') || `${listed.getTime()}`
    if (inRange(listed, newCurrentStart, now)) newKeys.add(key)
    else if (inRange(listed, newPriorStart, newCurrentStart)) newPriorKeys.add(key)
  }

  const sold12 = soldCurrent.length
  const soldPrior12 = soldPrior.length
  const pace = sold12 > 0 ? sold12 / 12 : null
  const pacePrior = soldPrior12 > 0 ? soldPrior12 / 12 : null
  const activeCount = active.length

  const timeline = buildTimeline(input.sold, active, now)

  return {
    activeCount,
    medianListPrice: roundMoney(medianList),
    avgListPsf: roundMoney(avgListPsf),
    sold12,
    soldPrior12,
    medianSold: roundMoney(medianSold),
    medianSoldPrior: roundMoney(medianSoldPrior),
    avgDom: roundMoney(average(doms)),
    avgDomPrior: roundMoney(average(domsPrior)),
    avgSoldPsf: roundMoney(average(positive(soldCurrent.map(soldPsf)))),
    avgSoldPsfPrior: roundMoney(average(positive(soldPrior.map(soldPsf)))),
    dollarVolume: roundMoney(soldPrices.length ? soldPrices.reduce((a, b) => a + b, 0) : null),
    dollarVolumePrior: roundMoney(
      soldPricesPrior.length ? soldPricesPrior.reduce((a, b) => a + b, 0) : null,
    ),
    saleToList,
    aboveAskingPct: compared ? round1((above / compared) * 100) : null,
    belowAskingPct: compared ? round1((below / compared) * 100) : null,
    newListings: newKeys.size,
    newListingsPrior: newPriorKeys.size,
    soldPerMonth: pace != null ? round1(pace) : null,
    soldPerMonthPrior: pacePrior != null ? round1(pacePrior) : null,
    moi: pace != null && pace > 0 ? round1(activeCount / pace) : null,
    moiPrior: pacePrior != null && pacePrior > 0 ? round1(activeCount / pacePrior) : null,
    absorption: activeCount > 0 && pace != null ? round1((pace / activeCount) * 100) : null,
    absorptionPrior:
      activeCount > 0 && pacePrior != null ? round1((pacePrior / activeCount) * 100) : null,
    priceTrend: timelineTrend(timeline, now, 0),
    priceTrendPrior: timelineTrend(timeline, now, 3),
    timeline,
  }
}

/**
 * Days from the original listing entry (fallback: list date) to the closing
 * date (fallback: sold date). Repliers `daysOnMarket` is days since the last
 * status change, which is a handful of days on a lot of closed clubs.
 */
export function cumulativeDom(row: Row): number | null {
  const start = listedAt(row)
  const end = closedAt(row)
  if (!start || !end) return null
  const days = Math.round((utcDay(end) - utcDay(start)) / 86_400_000)
  if (!Number.isFinite(days) || days < 0 || days > 3650) return null
  return days
}

function buildTimeline(sold: Row[], active: Row[], now: Date): ClubMarketTimelineMonth[] {
  const months: ClubMarketTimelineMonth[] = []
  for (let i = 23; i >= 0; i--) {
    const cursor = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1))
    const key = monthKey(cursor)
    const inMonth = sold.filter((row) => {
      const closed = closedAt(row)
      return closed ? monthKey(closed) === key : false
    })
    const listed = [...active, ...sold].filter((row) => {
      const listedOn = listedAt(row)
      return listedOn ? monthKey(listedOn) === key : false
    })
    const prices = nums(inMonth.map((row) => money(row.soldPrice)))
    months.push({
      month: key,
      newListings: listed.length,
      soldCount: inMonth.length,
      medianSoldPrice: roundMoney(median(prices)),
      avgDom: roundMoney(average(nums(inMonth.map(cumulativeDom)))),
      soldPriceSqft: roundMoney(average(positive(inMonth.map(soldPsf)))),
    })
  }
  return months
}

/** Average of monthly medians for a 3-month block. offset 0 = last 3 complete months. */
function timelineTrend(
  timeline: ClubMarketTimelineMonth[],
  now: Date,
  offset: number,
): number | null {
  const complete = timeline.filter((month) => month.month < monthKey(now))
  const slice = complete.slice(-(3 + offset), offset === 0 ? undefined : -offset)
  const medians = slice
    .map((month) => month.medianSoldPrice)
    .filter((n): n is number => n != null && n > 0)
  const value = average(medians)
  return value != null ? Math.round(value) : null
}

function listedAt(row: Row): Date | null {
  const timestamps = row.timestamps as { listingEntryDate?: string | null } | null | undefined
  return parseDate(timestamps?.listingEntryDate) ?? parseDate(row.listDate)
}

function closedAt(row: Row): Date | null {
  const timestamps = row.timestamps as { closedDate?: string | null } | null | undefined
  return parseDate(timestamps?.closedDate) ?? parseDate(row.soldDate)
}

function listPsf(row: Row): number | null {
  return pricePerSqft(money(row.listPrice), sqftOf(row))
}

function soldPsf(row: Row): number | null {
  return pricePerSqft(money(row.soldPrice), sqftOf(row))
}

function pricePerSqft(price: number | null, sqft: number | null): number | null {
  if (price == null || sqft == null || price <= 0 || sqft <= 100) return null
  return price / sqft
}

function sqftOf(row: Row): number | null {
  const details = row.details as { sqft?: unknown } | null | undefined
  return money(details?.sqft)
}

function money(value: unknown): number | null {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  return Number.isFinite(n) ? n : null
}

function parseDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}

function utcDay(date: Date): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 86_400_000)
}

function inRange(date: Date | null, start: Date, end: Date): boolean {
  if (!date) return false
  const t = date.getTime()
  return t >= start.getTime() && t < end.getTime()
}

function monthKey(date: Date): string {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`
}

function nums(values: Array<number | null>): number[] {
  return values.filter((n): n is number => n != null && Number.isFinite(n) && n >= 0)
}

function positive(values: Array<number | null>): number[] {
  return values.filter((n): n is number => n != null && n > 0)
}

function median(values: number[]): number | null {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

function average(values: number[]): number | null {
  if (!values.length) return null
  return values.reduce((sum, n) => sum + n, 0) / values.length
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

function roundMoney(n: number | null): number | null {
  return n == null ? null : Math.round(n)
}
