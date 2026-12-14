/**
 * Neighborhood pages: nightly suggestions + stats, admin review, public reads.
 *
 * Sync (per active city):
 *   - active listings per MLS neighborhood name: one Repliers aggregates call
 *   - sales in the last 12 months per name: the stored sold index (Mongo)
 *   - names grouped into suggested pages (lib/neighborhoodNames.ts)
 * A name already on a page keeps feeding that page. A reviewed page is never
 * renamed or regrouped by the sync; new spellings that look like an approved
 * page wait in `newMlsNames` for a person.
 *
 * A page is public once approved, and indexed only when it also has an
 * approved write-up and meets the admin price and inventory floors.
 */
import config from '../config.js'
import { activeCities, mlsPlaceName, slugify } from '../config/activeMarkets.js'
import { NeighborhoodPageModel, type INeighborhoodPage } from '../models/NeighborhoodPage.js'
import { SoldListingIndexModel } from '../models/SoldListingIndex.js'
import { RplStandardStatus, RplType } from '../types/repliers.js'
import { neighborhoodSlug, suggestNeighborhoodGroups } from '../lib/neighborhoodNames.js'
import { adminSettingsService, repliersListings } from './instances.js'

export const NEIGHBORHOOD_PAGES_SETTINGS_KEY = 'neighborhood_pages'

export type NeighborhoodPagesSettings = {
  /** Median sale price over the last 12 months must be at least this. */
  minMedianPrice: number
  /** Homes for sale needed for the page to be indexed. */
  minActive: number
}

/** Andy's starting floor (2026-12-14). */
export const DEFAULT_NEIGHBORHOOD_PAGES_SETTINGS: NeighborhoodPagesSettings = {
  minMedianPrice: 300_000,
  minActive: 3,
}

export async function getNeighborhoodPagesSettings(): Promise<NeighborhoodPagesSettings> {
  const setting = await adminSettingsService.getSetting(NEIGHBORHOOD_PAGES_SETTINGS_KEY)
  const value = (setting?.value ?? {}) as Partial<NeighborhoodPagesSettings>
  return {
    minMedianPrice: Number(value.minMedianPrice ?? DEFAULT_NEIGHBORHOOD_PAGES_SETTINGS.minMedianPrice),
    minActive: Number(value.minActive ?? DEFAULT_NEIGHBORHOOD_PAGES_SETTINGS.minActive),
  }
}

export async function saveNeighborhoodPagesSettings(
  settings: NeighborhoodPagesSettings,
  updatedBy?: string,
): Promise<NeighborhoodPagesSettings> {
  await adminSettingsService.updateSetting(NEIGHBORHOOD_PAGES_SETTINGS_KEY, settings, updatedBy)
  return settings
}

export function meetsFloors(
  page: Pick<INeighborhoodPage, 'medianSoldPrice12m' | 'activeCount'>,
  settings: NeighborhoodPagesSettings,
): boolean {
  return (
    page.medianSoldPrice12m != null &&
    page.medianSoldPrice12m >= settings.minMedianPrice &&
    page.activeCount >= settings.minActive
  )
}

export function isIndexable(page: INeighborhoodPage, settings: NeighborhoodPagesSettings): boolean {
  return page.status === 'approved' && page.writeUpStatus === 'approved' && meetsFloors(page, settings)
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2)
}

async function activeCountsByName(cityName: string): Promise<Record<string, number>> {
  const result = (await repliersListings.search(
    {
      city: [mlsPlaceName(cityName)],
      type: [RplType.Sale],
      standardStatus: [RplStandardStatus.Active, RplStandardStatus.ComingSoon],
      boardId: config.settings.defaults.boardId,
      listings: false,
      resultsPerPage: 1,
      aggregates: 'address.neighborhood',
    } as unknown as Parameters<typeof repliersListings.search>[0],
    false,
  )) as unknown as {
    aggregates?: { address?: { neighborhood?: Record<string, number> }; 'address.neighborhood'?: Record<string, number> }
  }
  const raw = result.aggregates?.address?.neighborhood ?? result.aggregates?.['address.neighborhood'] ?? {}
  return Object.fromEntries(Object.entries(raw).map(([name, n]) => [name.trim(), Number(n) || 0]))
}

async function soldPricesByName(cityName: string, since: string): Promise<Map<string, number[]>> {
  const rows = await SoldListingIndexModel.aggregate<{ _id: string; prices: number[] }>([
    {
      $match: {
        'address.city': { $regex: `^${mlsPlaceName(cityName).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, $options: 'i' },
        soldDate: { $gte: since },
        neighborhood: { $exists: true, $ne: '' },
        soldPrice: { $gt: 0 },
      },
    },
    { $group: { _id: '$neighborhood', prices: { $push: '$soldPrice' } } },
  ])
  return new Map(rows.map((r) => [r._id.trim(), r.prices]))
}

function statsFor(names: string[], active: Record<string, number>, sold: Map<string, number[]>) {
  const prices = names.flatMap((n) => sold.get(n) ?? [])
  return {
    activeCount: names.reduce((sum, n) => sum + (active[n] ?? 0), 0),
    soldCount12m: prices.length,
    medianSoldPrice12m: median(prices),
  }
}

async function uniqueSlug(citySlug: string, wanted: string): Promise<string> {
  let slug = wanted || 'neighborhood'
  for (let i = 2; await NeighborhoodPageModel.exists({ citySlug, slug }); i++) slug = `${wanted}-${i}`
  return slug
}

export async function syncCityNeighborhoods(
  city: { name: string; county?: string },
  now = new Date(),
): Promise<{ city: string; names: number; created: number; updated: number }> {
  const citySlug = slugify(city.name)
  const since = new Date(now)
  since.setUTCFullYear(since.getUTCFullYear() - 1)
  const [active, sold] = await Promise.all([
    activeCountsByName(city.name),
    soldPricesByName(city.name, since.toISOString().slice(0, 10)),
  ])
  const names = [...new Set([...Object.keys(active), ...sold.keys()])].filter(Boolean)

  const existing = await NeighborhoodPageModel.find({ citySlug }).lean<INeighborhoodPage[]>()
  const owner = new Map<string, INeighborhoodPage>()
  for (const page of existing) for (const n of page.mlsNames) owner.set(n.toLowerCase(), page)

  // Names not on any page yet get grouped into suggestions.
  const loose = names.filter((n) => !owner.has(n.toLowerCase()))
  let created = 0
  for (const group of suggestNeighborhoodGroups(loose, active)) {
    const slug = neighborhoodSlug(group.label)
    const match = existing.find((p) => p.slug === slug)
    if (match && match.status === 'suggested') {
      await NeighborhoodPageModel.updateOne({ _id: match._id }, { $addToSet: { mlsNames: { $each: group.raw } } })
      match.mlsNames.push(...group.raw)
      continue
    }
    if (match) {
      // Reviewed page: hold new spellings for a person to accept.
      await NeighborhoodPageModel.updateOne({ _id: match._id }, { $addToSet: { newMlsNames: { $each: group.raw } } })
      continue
    }
    const doc = await NeighborhoodPageModel.create({
      citySlug,
      cityName: city.name,
      county: city.county,
      name: group.label,
      slug: await uniqueSlug(citySlug, slug),
      mlsNames: group.raw,
      status: 'suggested',
    })
    existing.push(doc.toObject() as INeighborhoodPage)
    created++
  }

  // Refresh stats on every page in the city (pages with no listings drop to 0).
  const pages = await NeighborhoodPageModel.find({ citySlug }).lean<INeighborhoodPage[]>()
  let updated = 0
  for (const page of pages) {
    await NeighborhoodPageModel.updateOne(
      { _id: page._id },
      { $set: { ...statsFor(page.mlsNames, active, sold), statsUpdatedAt: now } },
    )
    updated++
  }
  return { city: city.name, names: names.length, created, updated }
}

let running: Promise<unknown> | null = null

/** Every active city, one at a time. One run at a time. */
export function syncAllNeighborhoodPages(): Promise<unknown> {
  running ??= (async () => {
    const results: unknown[] = []
    for (const city of activeCities) {
      try {
        results.push(await syncCityNeighborhoods(city))
      } catch (err) {
        results.push({ city: city.name, error: err instanceof Error ? err.message : String(err) })
      }
    }
    return results
  })().finally(() => {
    running = null
  })
  return running
}

// ── Admin edits ────────────────────────────────────────────────────────────

export async function mergeNeighborhoodPages(targetId: string, sourceIds: string[]): Promise<INeighborhoodPage | null> {
  const sources = await NeighborhoodPageModel.find({ _id: { $in: sourceIds } }).lean<INeighborhoodPage[]>()
  const target = await NeighborhoodPageModel.findById(targetId)
  if (!target) return null
  const others = sources.filter((s) => String(s._id) !== String(target._id) && s.citySlug === target.citySlug)
  target.mlsNames = [...new Set([...target.mlsNames, ...others.flatMap((s) => s.mlsNames)])]
  target.activeCount += others.reduce((sum, s) => sum + (s.activeCount ?? 0), 0)
  await target.save()
  await NeighborhoodPageModel.deleteMany({ _id: { $in: others.map((s) => s._id) } })
  return target.toObject() as INeighborhoodPage
}

/** Move one MLS spelling off a page into its own suggested page. */
export async function splitNeighborhoodName(id: string, mlsName: string): Promise<INeighborhoodPage | null> {
  const page = await NeighborhoodPageModel.findById(id)
  if (!page || !page.mlsNames.includes(mlsName) || page.mlsNames.length < 2) return null
  page.mlsNames = page.mlsNames.filter((n) => n !== mlsName)
  await page.save()
  const doc = await NeighborhoodPageModel.create({
    citySlug: page.citySlug,
    cityName: page.cityName,
    county: page.county,
    name: mlsName,
    slug: await uniqueSlug(page.citySlug, neighborhoodSlug(mlsName)),
    mlsNames: [mlsName],
    status: 'suggested',
  })
  return doc.toObject() as INeighborhoodPage
}

export type NeighborhoodPageEdit = Partial<
  Pick<INeighborhoodPage, 'name' | 'slug' | 'status' | 'writeUp' | 'writeUpStatus' | 'mlsNames' | 'newMlsNames'>
>

export async function updateNeighborhoodPage(
  id: string,
  edit: NeighborhoodPageEdit,
  reviewedBy?: string,
): Promise<INeighborhoodPage | { error: string } | null> {
  const page = await NeighborhoodPageModel.findById(id)
  if (!page) return null
  if (edit.slug && edit.slug !== page.slug) {
    if (await NeighborhoodPageModel.exists({ citySlug: page.citySlug, slug: edit.slug })) {
      return { error: 'Another page in this city already uses that URL' }
    }
  }
  Object.assign(page, edit)
  if (edit.status && edit.status !== 'suggested') {
    page.reviewedBy = reviewedBy
    page.reviewedAt = new Date()
  }
  await page.save()
  return page.toObject() as INeighborhoodPage
}

// ── Reads ──────────────────────────────────────────────────────────────────

export async function listNeighborhoodPagesForAdmin(filter: {
  citySlug?: string
  status?: string
  qualifies?: boolean
  q?: string
}): Promise<{ pages: Array<INeighborhoodPage & { meetsFloors: boolean; indexable: boolean }>; settings: NeighborhoodPagesSettings }> {
  const settings = await getNeighborhoodPagesSettings()
  const query: Record<string, unknown> = {}
  if (filter.citySlug) query['citySlug'] = filter.citySlug
  if (filter.status) query['status'] = filter.status
  if (filter.q) {
    const rx = { $regex: filter.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' }
    query['$or'] = [{ name: rx }, { mlsNames: rx }]
  }
  if (filter.qualifies) {
    query['medianSoldPrice12m'] = { $gte: settings.minMedianPrice }
    query['activeCount'] = { $gte: settings.minActive }
  }
  const pages = await NeighborhoodPageModel.find(query)
    .sort({ cityName: 1, activeCount: -1 })
    .limit(2000)
    .lean<INeighborhoodPage[]>()
  return {
    settings,
    pages: pages.map((p) => ({ ...p, meetsFloors: meetsFloors(p, settings), indexable: isIndexable(p, settings) })),
  }
}

/** Public: an approved page, or null. */
export async function getPublicNeighborhoodPage(citySlug: string, slug: string) {
  const page = await NeighborhoodPageModel.findOne({ citySlug, slug, status: 'approved' }).lean<INeighborhoodPage>()
  if (!page) return null
  const settings = await getNeighborhoodPagesSettings()
  return publicShape(page, settings)
}

/** Public: approved pages in a city (for city-page links), biggest first. */
export async function listPublicNeighborhoodPages(citySlug?: string) {
  const settings = await getNeighborhoodPagesSettings()
  const pages = await NeighborhoodPageModel.find({ status: 'approved', ...(citySlug ? { citySlug } : {}) })
    .sort({ activeCount: -1 })
    .lean<INeighborhoodPage[]>()
  return pages.map((p) => publicShape(p, settings))
}

function publicShape(page: INeighborhoodPage, settings: NeighborhoodPagesSettings) {
  return {
    citySlug: page.citySlug,
    cityName: page.cityName,
    county: page.county,
    name: page.name,
    slug: page.slug,
    mlsNames: page.mlsNames,
    activeCount: page.activeCount,
    soldCount12m: page.soldCount12m,
    medianSoldPrice12m: page.medianSoldPrice12m,
    writeUp: page.writeUpStatus === 'approved' ? page.writeUp ?? null : null,
    indexable: isIndexable(page, settings),
    updatedAt: page.updatedAt,
  }
}
