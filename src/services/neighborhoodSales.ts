/**
 * Stored MLS sales for neighborhood and condo building page stats.
 *
 * The page sync used to read the sold sitemap index, which keeps one row per
 * address and is capped in size, so it missed most sales (Sandalfoot Cove:
 * 10 sales in 12 months vs 52 on the MLS, 2026-12-17). This store keeps every
 * sale in the window, once per MLS number, the same way the website's
 * neighborhood page counts them (pageGeneration.fetchNeighborhoodSales).
 *
 * First run: the whole window, one month at a time (about 1,800 Repliers
 * calls for 2 years). After that: the last 45 days each night (about 120
 * calls), since closings are often posted days after the sale date.
 */
import config from '../config.js'
import {
  NeighborhoodSaleModel,
  NeighborhoodSaleStateModel,
  type INeighborhoodSale,
} from '../models/NeighborhoodSale.js'
import { RplLastStatus, RplSortBy, RplStatus, RplType } from '../types/repliers.js'
import { after429 } from '../lib/esListingSync.js'
import { repliersListings } from './instances.js'

const STATE_ID = 'neighborhood-sales'
const LOOKBACK_DAYS = 45
/** Repliers serves at most ~10,000 rows per query: split a date range above this. */
const SPLIT_AT = 9_500
const PAGE_SIZE = 100
const FIELDS = 'mlsNumber,soldPrice,soldDate,address.city,address.neighborhood'
const WRITE_BATCH = 1000

export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function addDays(day: string, days: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return isoDay(d)
}

/** [from, to] split in two halves that do not overlap; null for a single day. */
export function splitRange(from: string, to: string): [[string, string], [string, string]] | null {
  const a = Date.parse(`${from}T00:00:00Z`)
  const b = Date.parse(`${to}T00:00:00Z`)
  const days = Math.round((b - a) / 86_400_000)
  if (days < 1) return null
  const mid = addDays(from, Math.floor(days / 2))
  return [
    [from, mid],
    [addDays(mid, 1), to],
  ]
}

/** Month-sized [from, to] ranges covering from..to. */
export function monthRanges(from: string, to: string): Array<[string, string]> {
  const out: Array<[string, string]> = []
  let start = from
  while (start <= to) {
    const d = new Date(`${start}T00:00:00Z`)
    d.setUTCMonth(d.getUTCMonth() + 1, 1)
    const end = addDays(isoDay(d), -1)
    out.push([start, end < to ? end : to])
    start = isoDay(d)
  }
  return out
}

export function toSaleRow(listing: Record<string, unknown>): INeighborhoodSale | null {
  const mlsNumber = String(listing['mlsNumber'] ?? '').trim()
  const address = (listing['address'] ?? {}) as Record<string, unknown>
  const city = String(address['city'] ?? '').trim().toLowerCase()
  const neighborhood = String(address['neighborhood'] ?? '').trim()
  const soldPrice = Number(listing['soldPrice'])
  const soldDate = String(listing['soldDate'] ?? '').slice(0, 10)
  if (!mlsNumber || !city || !neighborhood || !(soldPrice > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(soldDate)) return null
  return { _id: mlsNumber, city, neighborhood, soldPrice, soldDate }
}

type SearchParams = Parameters<typeof repliersListings.search>[0]

function rangeParams(from: string, to: string, extra: Record<string, unknown>): SearchParams {
  return {
    type: [RplType.Sale],
    status: [RplStatus.U],
    lastStatus: [RplLastStatus.Sld],
    minSoldDate: from,
    maxSoldDate: to,
    boardId: config.settings.defaults.boardId,
    ...extra,
  } as unknown as SearchParams
}

async function search(params: SearchParams): Promise<{ count: number; listings: Record<string, unknown>[] }> {
  const res = (await after429(() => repliersListings.search(params, false))) as unknown as {
    count?: number
    listings?: Record<string, unknown>[]
  }
  return { count: Number(res.count ?? 0), listings: res.listings ?? [] }
}

/** Every sale sold from..to, split into smaller date ranges while one is too big to page through. */
async function fetchRange(from: string, to: string): Promise<INeighborhoodSale[]> {
  const first = await search(
    rangeParams(from, to, { listings: true, resultsPerPage: PAGE_SIZE, pageNum: 1, sortBy: RplSortBy.soldDateAsc, fields: FIELDS }),
  )
  if (first.count > SPLIT_AT) {
    const halves = splitRange(from, to)
    if (halves) return [...(await fetchRange(...halves[0])), ...(await fetchRange(...halves[1]))]
  }
  let listings = first.listings
  const pages = Math.ceil(Math.min(first.count, SPLIT_AT) / PAGE_SIZE)
  for (let pageNum = 2; pageNum <= pages; pageNum++) {
    const next = await search(
      rangeParams(from, to, { listings: true, resultsPerPage: PAGE_SIZE, pageNum, sortBy: RplSortBy.soldDateAsc, fields: FIELDS }),
    )
    if (!next.listings.length) break
    listings = listings.concat(next.listings)
  }
  return listings.map(toSaleRow).filter((r): r is INeighborhoodSale => r !== null)
}

async function save(rows: INeighborhoodSale[]): Promise<void> {
  for (let i = 0; i < rows.length; i += WRITE_BATCH) {
    await NeighborhoodSaleModel.bulkWrite(
      rows.slice(i, i + WRITE_BATCH).map(({ _id, ...fields }) => ({
        updateOne: { filter: { _id }, update: { $set: fields }, upsert: true },
      })),
      { ordered: false },
    )
  }
}

/**
 * Bring the store up to date for sales since `windowStart` (YYYY-MM-DD):
 * fill the whole window when it is not complete yet, else the last 45 days.
 * Sales older than the window are removed.
 */
export async function syncNeighborhoodSales(windowStart: string, now = new Date()) {
  const today = isoDay(now)
  const state = await NeighborhoodSaleStateModel.findById(STATE_ID).lean()
  const full = !state?.filledFrom || state.filledFrom > windowStart
  const from = full ? windowStart : addDays(today, -LOOKBACK_DAYS)
  let rows = 0
  for (const [a, b] of monthRanges(from, today)) {
    const got = await fetchRange(a, b)
    await save(got)
    rows += got.length
  }
  await NeighborhoodSaleStateModel.updateOne(
    { _id: STATE_ID },
    { $set: { filledFrom: full ? windowStart : state!.filledFrom, syncedAt: now } },
    { upsert: true },
  )
  const removed = (await NeighborhoodSaleModel.deleteMany({ soldDate: { $lt: windowStart } })).deletedCount
  return { full, from, rows, removed }
}

export type Sale = { price: number; date: string }

/** A city's stored sales since `since`, grouped by MLS neighborhood name. */
export async function salesByName(mlsCity: string, since: string): Promise<Map<string, Sale[]>> {
  const rows = await NeighborhoodSaleModel.find(
    { city: mlsCity.trim().toLowerCase(), soldDate: { $gte: since } },
    { neighborhood: 1, soldPrice: 1, soldDate: 1 },
  ).lean<INeighborhoodSale[]>()
  const out = new Map<string, Sale[]>()
  for (const r of rows) {
    const list = out.get(r.neighborhood) ?? []
    list.push({ price: r.soldPrice, date: r.soldDate })
    out.set(r.neighborhood, list)
  }
  return out
}
