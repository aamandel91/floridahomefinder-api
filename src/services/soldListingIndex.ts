/**
 * Stored sold-homes index for the sold sitemap.
 *
 * Before this, the sold sitemap walked every sale in its window from
 * Repliers once a day and held the whole list in memory, which capped it at
 * 3 years (~265k sales). Now sales are saved to Mongo one month at a time:
 *
 * - Recent pass, once a day: re-reads the last RECENT_DAYS of sales, so late
 *   MLS updates are picked up.
 * - Backfill, a few months per hourly run: walks back from the current month
 *   to SOLD_INDEX_SINCE (default 2016-01-01) and then stops.
 *
 * /listings/sitemap?sold=1 pages from this collection once it has rows.
 * One row per /homes/ URL; when an address sold more than once, the latest
 * sale wins.
 */
import mongoose from 'mongoose'
import config from '../config.js'
import {
  SoldListingIndexModel,
  SoldListingIndexStateModel,
  type ISoldListingIndex,
  type ISoldListingIndexState,
} from '../models/SoldListingIndex.js'
import { collectSoldRows, type ListingSitemapPage } from './listingSitemap.js'
import { listingSitemapPath, type ListingSitemapRow } from './listingSitemapRows.js'
import { repliersListings } from './instances.js'

// v2 (2026-12-14): rows also carry neighborhood + soldPrice, so the
// backfill restarts once from the current month to fill them in.
// v3 (2026-12-17): the walk no longer drops sales the MLS marks displayPublic N
// (about 2 in 3 sales), so the backfill restarts once more to add them.
const STATE_ID = 'sold-sitemap-v3'
const RECENT_DAYS = 14
const RECENT_EVERY_MS = 20 * 60 * 60 * 1000
const DEFAULT_SINCE = '2016-01-01'
/** Months walked per run; about 100 Repliers calls each. */
const DEFAULT_MONTHS_PER_RUN = 4
/**
 * Stop the backfill when the database passes this size, so a small Atlas
 * plan cannot fill up (a full database also blocks lead writes). The
 * website's sitemap snapshots live in the same database and grow with this
 * index (two copies of every sold URL), hence the headroom under the free
 * plan's 512 MB. The full 10 years needs about 1 GB: on a bigger plan set
 * SOLD_INDEX_DB_CAP_MB (e.g. 4000).
 */
const DEFAULT_DB_CAP_MB = 300
const WRITE_BATCH = 1000
/** Rows checked per Repliers call / calls per run when purging commercial rows. */
const PURGE_BATCH = 100
const PURGE_BATCHES_PER_RUN = 200

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10)
}

/** First day of the month before `monthStart` (both YYYY-MM-DD). */
export function previousMonthStart(monthStart: string): string {
  const date = new Date(`${monthStart}T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() - 1, 1)
  return isoDay(date)
}

/** Last day of the month that starts on `monthStart`. */
export function monthEnd(monthStart: string): string {
  const date = new Date(`${monthStart}T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() + 1, 0)
  return isoDay(date)
}

export function currentMonthStart(now = new Date()): string {
  return isoDay(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)))
}

/** The stored row for one sitemap row, or null when it has no indexable path. */
export function toIndexDoc(row: ListingSitemapRow): ISoldListingIndex | null {
  const path = listingSitemapPath(row)
  const soldDate = row.updatedOn ? String(row.updatedOn).slice(0, 10) : ''
  if (!path || !/^\d{4}-\d{2}-\d{2}$/.test(soldDate)) return null
  const address = Object.fromEntries(
    Object.entries(row.address).filter(([, value]) => value != null && value !== ''),
  ) as ISoldListingIndex['address']
  const doc: ISoldListingIndex = { _id: path, mlsNumber: row.mlsNumber, soldDate, address }
  if (row.images[0]) doc.image = row.images[0]
  if (row.neighborhood) doc.neighborhood = row.neighborhood
  if (row.soldPrice) doc.soldPrice = row.soldPrice
  return doc
}

export function fromIndexDoc(doc: ISoldListingIndex): ListingSitemapRow {
  return {
    mlsNumber: doc.mlsNumber,
    updatedOn: doc.soldDate,
    images: doc.image ? [doc.image] : [],
    hideAddress: false,
    address: doc.address ?? {},
  }
}

function isDuplicateKeyOnly(err: unknown): boolean {
  const writeErrors = (err as { writeErrors?: Array<{ code?: number; err?: { code?: number } }> })?.writeErrors
  if (!Array.isArray(writeErrors) || writeErrors.length === 0) {
    return (err as { code?: number })?.code === 11000
  }
  return writeErrors.every((e) => (e.code ?? e.err?.code) === 11000)
}

/**
 * Upsert rows; an existing row with a later sale is kept. (The filter then
 * misses, the upsert's insert hits the _id, and that duplicate-key error is
 * the expected "keep the newer sale" outcome.)
 */
async function saveDocs(docs: ISoldListingIndex[]): Promise<void> {
  for (let i = 0; i < docs.length; i += WRITE_BATCH) {
    const batch = docs.slice(i, i + WRITE_BATCH)
    try {
      await SoldListingIndexModel.bulkWrite(
        batch.map(({ _id, ...fields }) => ({
          updateOne: {
            // On insert, _id comes from this filter.
            filter: { _id, soldDate: { $lte: fields.soldDate } },
            update: { $set: fields },
            upsert: true,
          },
        })),
        { ordered: false },
      )
    } catch (err) {
      if (!isDuplicateKeyOnly(err)) throw err
    }
  }
}

/** Save every sale closed between two dates (inclusive). Returns rows saved. */
export async function syncSoldRange(minSoldDate: string, maxSoldDate: string): Promise<number> {
  const rows = await collectSoldRows(config.settings.defaults.boardId, minSoldDate, maxSoldDate)
  const docs = rows.map(toIndexDoc).filter((doc): doc is ISoldListingIndex => doc !== null)
  await saveDocs(docs)
  return docs.length
}

async function databaseMb(): Promise<number> {
  const db = mongoose.connection.db
  if (!db) return 0
  const stats = await db.stats()
  return ((Number(stats['dataSize']) || 0) + (Number(stats['indexSize']) || 0)) / (1024 * 1024)
}

/**
 * One-time cleanup (Andy, 2026-12-16): rows saved before the no-commercial
 * rule may be commercial sales. Checks stored rows 100 at a time against
 * Repliers and deletes the commercial ones; resumes where it stopped.
 * Returns rows deleted this run, or null once the purge is done.
 */
export async function purgeCommercialRows(
  state: ISoldListingIndexState,
  maxBatches = PURGE_BATCHES_PER_RUN,
): Promise<number | null> {
  if (state.commercialPurgedAt) return null
  let after = state.commercialPurgeAfter ?? ''
  let deleted = 0
  for (let batch = 0; batch < maxBatches; batch++) {
    const docs = await SoldListingIndexModel.find(after ? { _id: { $gt: after } } : {}, { mlsNumber: 1 })
      .sort({ _id: 1 })
      .limit(PURGE_BATCH)
      .lean<Array<Pick<ISoldListingIndex, '_id' | 'mlsNumber'>>>()
    if (!docs.length) {
      await SoldListingIndexStateModel.updateOne(
        { _id: state._id },
        { $set: { commercialPurgedAt: new Date() } },
        { upsert: true },
      )
      break
    }
    const commercial = await repliersListings.commercialMlsNumbers(
      [...new Set(docs.map((d) => d.mlsNumber))],
      config.settings.defaults.boardId,
    )
    const ids = docs.filter((d) => commercial.has(d.mlsNumber)).map((d) => d._id)
    if (ids.length) {
      const result = await SoldListingIndexModel.deleteMany({ _id: { $in: ids } })
      deleted += result.deletedCount ?? 0
    }
    after = docs[docs.length - 1]!._id
    await SoldListingIndexStateModel.updateOne(
      { _id: state._id },
      { $set: { commercialPurgeAfter: after } },
      { upsert: true },
    )
  }
  if (deleted) console.log('[sold-index] commercial purge deleted', deleted, 'rows')
  return deleted
}

export type SoldIndexSyncResult = {
  recent: number | null
  months: Array<{ from: string; to: string; rows: number }>
  backfilledFrom: string | null
  /** Commercial rows deleted this run; null once that purge is done. */
  commercialPurged: number | null
  done: boolean
  stoppedForSize: boolean
  totalRows: number
}

let running: Promise<SoldIndexSyncResult> | null = null

/** One run at a time: a second call while one is running joins it. */
export function runSoldListingIndexSync(opts: { months?: number; now?: Date } = {}): Promise<SoldIndexSyncResult> {
  running ??= syncOnce(opts).finally(() => {
    running = null
  })
  return running
}

async function syncOnce(opts: { months?: number; now?: Date }): Promise<SoldIndexSyncResult> {
  const now = opts.now ?? new Date()
  const since = process.env['SOLD_INDEX_SINCE'] || DEFAULT_SINCE
  const capMb = Number(process.env['SOLD_INDEX_DB_CAP_MB']) || DEFAULT_DB_CAP_MB
  const maxMonths = opts.months ?? DEFAULT_MONTHS_PER_RUN
  const state: ISoldListingIndexState = (await SoldListingIndexStateModel.findById(STATE_ID).lean<ISoldListingIndexState>()) ?? { _id: STATE_ID }

  let recent: number | null = null
  if (!state.recentSyncedAt || now.getTime() - new Date(state.recentSyncedAt).getTime() > RECENT_EVERY_MS) {
    const from = new Date(now)
    from.setUTCDate(from.getUTCDate() - RECENT_DAYS)
    recent = await syncSoldRange(isoDay(from), isoDay(now))
    await SoldListingIndexStateModel.updateOne(
      { _id: STATE_ID },
      { $set: { recentSyncedAt: now } },
      { upsert: true },
    )
  }

  const commercialPurged = await purgeCommercialRows(state)

  const months: SoldIndexSyncResult['months'] = []
  let backfilledFrom = state.backfilledFrom ?? null
  let stoppedForSize = false
  while (months.length < maxMonths) {
    const start = backfilledFrom ? previousMonthStart(backfilledFrom) : currentMonthStart(now)
    if (monthEnd(start) < since) break
    if ((await databaseMb()) > capMb) {
      stoppedForSize = true
      console.warn('[sold-index] backfill paused: database over', capMb, 'MB')
      break
    }
    const from = start < since ? since : start
    const to = backfilledFrom ? monthEnd(start) : isoDay(now)
    const rows = await syncSoldRange(from, to)
    months.push({ from, to, rows })
    backfilledFrom = start
    await SoldListingIndexStateModel.updateOne(
      { _id: STATE_ID },
      { $set: { backfilledFrom } },
      { upsert: true },
    )
  }

  const done = backfilledFrom != null && monthEnd(previousMonthStart(backfilledFrom)) < since
  const totalRows = await SoldListingIndexModel.estimatedDocumentCount()
  return { recent, months, backfilledFrom, commercialPurged, done, stoppedForSize, totalRows }
}

/**
 * One sold sitemap page from the stored index, in path order. Null while
 * the index is empty, so the caller can fall back to the Repliers walk.
 */
export async function getStoredSoldSitemapPage(
  page: number,
  pageSize: number,
  metaOnly: boolean,
): Promise<ListingSitemapPage | null> {
  const total = await SoldListingIndexModel.estimatedDocumentCount()
  if (total === 0) return null
  const pages = Math.ceil(total / pageSize)
  if (metaOnly || page < 1) return { total, pages, entries: [] }
  const docs = await SoldListingIndexModel.find({})
    .sort({ _id: 1 })
    .skip((page - 1) * pageSize)
    .limit(pageSize)
    .lean<ISoldListingIndex[]>()
  return { total, pages, entries: docs.map(fromIndexDoc) }
}
