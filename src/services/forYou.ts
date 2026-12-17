/**
 * Homepage "Just for you" (Andy 2026-12-17, Sierra webinar): new listings like
 * the homes this browser has been looking at, signed up or not. Shown only
 * once the visitor viewed 3+ homes; the homepage puts it above the listing
 * tabs. Uses the same profile as the auto-search ("Homes picked for you"),
 * leaves out homes they already viewed and homes they hid ("Not for me").
 */
import config from '../config.js'
import { BrowseEventModel } from '../models/BrowseEvent.js'
import { buildFromActivity, describeAutoSearch, type BrowseRow } from './autoSearchProfile.js'
import { filtersToListingsSearchParams } from './crmSavedSearchBatch.js'
import { hiddenFor } from './hiddenHomes.js'
import { listingsService } from './instances.js'
import type { RplListingsSearchDto } from '../validate/listings.js'

export const FOR_YOU_RULES = {
  /** Distinct homes viewed before the row shows. */
  minViewedHomes: 3,
  lookbackDays: 30,
  /** New listings from the last N days. */
  listedWithinDays: 30,
  limit: 12,
  cacheMs: 10 * 60 * 1000,
} as const

/** Same slim card fields as the homepage rails (web src/services/freshness.ts CARD_FIELDS). */
const CARD_FIELDS =
  'mlsNumber,listPrice,originalPrice,listPriceLog,address,details.numBedrooms,details.numBathrooms,details.numBathroomsHalf,details.sqft,details.propertyType,details.style,images,openHouse,updatedOn,timestamps,lastStatus,standardStatus,permissions'

export type ForYouResult = { summary: string | null; listings: Record<string, unknown>[]; fetchedAt: string }

const cache = new Map<string, { at: number; value: ForYouResult }>()

export async function forYouListings(visitorId: string, now = new Date()): Promise<ForYouResult> {
  const hit = cache.get(visitorId)
  if (hit && now.getTime() - hit.at < FOR_YOU_RULES.cacheMs) return hit.value
  const empty: ForYouResult = { summary: null, listings: [], fetchedAt: now.toISOString() }

  const since = new Date(now.getTime() - FOR_YOU_RULES.lookbackDays * 86_400_000)
  const hidden = new Set((await hiddenFor([visitorId])).map((h) => h.mlsNumber))
  const rows = ((await BrowseEventModel.find({ visitorId, lastAt: { $gte: since } }).lean()) as unknown as BrowseRow[]).filter(
    (r) => !(r.kind === 'listing' && hidden.has(r.key)),
  )
  const viewed = new Set(rows.filter((r) => r.kind === 'listing').map((r) => r.key))
  let value = empty
  if (viewed.size >= FOR_YOU_RULES.minViewedHomes) {
    const built = buildFromActivity(rows, new Map(), now)
    if (built) {
      const minListDate = new Date(now.getTime() - FOR_YOU_RULES.listedWithinDays * 86_400_000).toISOString().slice(0, 10)
      const result = (await listingsService.search({
        ...filtersToListingsSearchParams(built.filters),
        boardId: config.settings.defaults.boardId,
        status: ['A'],
        sortBy: 'createdOnDesc',
        minListDate,
        resultsPerPage: FOR_YOU_RULES.limit * 2,
        pageNum: 1,
        listings: true,
        fields: CARD_FIELDS,
      } as unknown as RplListingsSearchDto)) as { listings?: Record<string, unknown>[] }
      const listings = (result.listings || [])
        .filter((l) => {
          const mls = String(l['mlsNumber'] || '')
          return mls && !viewed.has(mls) && !hidden.has(mls)
        })
        .slice(0, FOR_YOU_RULES.limit)
      value = { summary: describeAutoSearch(built.filters), listings, fetchedAt: now.toISOString() }
    }
  }
  cache.set(visitorId, { at: now.getTime(), value })
  if (cache.size > 5000) cache.delete(cache.keys().next().value as string)
  return value
}

/** Drop a visitor's cached row (after they hide or unhide a home). */
export function forgetForYou(visitorId: string): void {
  cache.delete(visitorId)
}
