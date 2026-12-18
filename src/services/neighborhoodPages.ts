/**
 * Neighborhood pages: nightly suggestions + stats, admin review, public reads.
 *
 * Sync (per active city):
 *   - active listings per MLS neighborhood name: one Repliers aggregates call
 *   - sales per name: the stored MLS sales (services/neighborhoodSales.ts),
 *     refreshed once at the start of each nightly run
 *   - names grouped into suggested pages (lib/neighborhoodNames.ts)
 * A name already on a page keeps feeding that page. A reviewed page is never
 * renamed or regrouped by the sync; new spellings that look like an approved
 * page wait in `newMlsNames` for a person.
 *
 * A page is public once approved, and indexed when it also meets the admin
 * price and inventory floors (a write-up is optional).
 *
 * Condo buildings (kind 'building') are pages whose sales are mostly MLS
 * style Condominium. They have their own floor (Andy 2026-12-16: median sale
 * over $500,000 in the last 2 years): a building under it is not public at
 * all, except the old Sierra condo pages that ranked in Google
 * (config/legacySierraCondoPages.ts), which are built whatever their price.
 */
import config from '../config.js'
import { activeCities, mlsPlaceName, slugify } from '../config/activeMarkets.js'
import { LEGACY_SIERRA_CONDO_PAGES } from '../config/legacySierraCondoPages.js'
import { NeighborhoodPageModel, type INeighborhoodPage } from '../models/NeighborhoodPage.js'
import { RplClass, RplLastStatus, RplStandardStatus, RplStatus, RplType } from '../types/repliers.js'
import { neighborhoodSlug, suggestNeighborhoodGroups } from '../lib/neighborhoodNames.js'
import { adminSettingsService, repliersListings } from './instances.js'
import { salesByName, syncNeighborhoodSales, type Sale } from './neighborhoodSales.js'

export const NEIGHBORHOOD_PAGES_SETTINGS_KEY = 'neighborhood_pages'
export const CONDO_BUILDING_PAGES_SETTINGS_KEY = 'condo_building_pages'

export type CondoBuildingPagesSettings = {
  /** Median sale price over the window must be above this. */
  minMedianPrice: number
  /** Sales needed in the window. */
  minSales: number
  /** Sales window in months. */
  months: number
}

/** Andy's floor (2026-12-16): median sale over $500,000 in the last 2 years. */
export const DEFAULT_CONDO_BUILDING_PAGES_SETTINGS: CondoBuildingPagesSettings = {
  minMedianPrice: 500_000,
  minSales: 5,
  months: 24,
}

export async function getCondoBuildingPagesSettings(): Promise<CondoBuildingPagesSettings> {
  const setting = await adminSettingsService.getSetting(CONDO_BUILDING_PAGES_SETTINGS_KEY)
  const value = (setting?.value ?? {}) as Partial<CondoBuildingPagesSettings>
  const d = DEFAULT_CONDO_BUILDING_PAGES_SETTINGS
  return {
    minMedianPrice: Number(value.minMedianPrice ?? d.minMedianPrice),
    minSales: Number(value.minSales ?? d.minSales),
    months: Number(value.months ?? d.months),
  }
}

export async function saveCondoBuildingPagesSettings(
  settings: CondoBuildingPagesSettings,
  updatedBy?: string,
): Promise<CondoBuildingPagesSettings> {
  await adminSettingsService.updateSetting(CONDO_BUILDING_PAGES_SETTINGS_KEY, settings, updatedBy)
  return settings
}

export type NeighborhoodPagesSettings = {
  /** Median sale price over the last 12 months must be at least this. */
  minMedianPrice: number
  /** Homes for sale needed for the page to be indexed. */
  minActive: number
}

/** Andy's starting floor (2026-12-14). */
export const DEFAULT_NEIGHBORHOOD_PAGES_SETTINGS: NeighborhoodPagesSettings = { minMedianPrice: 300_000, minActive: 3 }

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

/**
 * A condo building clears the building floor: median above the minimum, with
 * enough sales. Old Sierra condo pages always do.
 */
export function meetsBuildingFloor(
  page: Pick<INeighborhoodPage, 'medianSoldPriceLong' | 'soldCountLong'> & { legacySierra?: boolean },
  settings: CondoBuildingPagesSettings,
): boolean {
  if (page.legacySierra) return true
  return (
    page.medianSoldPriceLong != null &&
    page.medianSoldPriceLong > settings.minMedianPrice &&
    (page.soldCountLong ?? 0) >= settings.minSales
  )
}

export function meetsFloors(
  page: Pick<INeighborhoodPage, 'medianSoldPrice12m' | 'activeCount'> &
    Partial<Pick<INeighborhoodPage, 'kind' | 'medianSoldPriceLong' | 'soldCountLong' | 'legacySierra'>>,
  settings: NeighborhoodPagesSettings,
  buildingSettings: CondoBuildingPagesSettings = DEFAULT_CONDO_BUILDING_PAGES_SETTINGS,
): boolean {
  if (page.kind === 'building') {
    return meetsBuildingFloor(
      {
        medianSoldPriceLong: page.medianSoldPriceLong ?? null,
        soldCountLong: page.soldCountLong ?? 0,
        legacySierra: page.legacySierra,
      },
      buildingSettings,
    )
  }
  return (
    page.medianSoldPrice12m != null &&
    page.medianSoldPrice12m >= settings.minMedianPrice &&
    page.activeCount >= settings.minActive
  )
}

export function isIndexable(
  page: INeighborhoodPage,
  settings: NeighborhoodPagesSettings,
  buildingSettings: CondoBuildingPagesSettings = DEFAULT_CONDO_BUILDING_PAGES_SETTINGS,
): boolean {
  // Andy 2026-12-17: an approved page above the floor goes into Google with or without a write-up.
  return page.status === 'approved' && meetsFloors(page, settings, buildingSettings)
}

/** Public at all: approved, and a building must also clear its floor. */
export function isPublic(page: INeighborhoodPage, buildingSettings: CondoBuildingPagesSettings): boolean {
  if (page.status !== 'approved') return false
  return page.kind !== 'building' || meetsBuildingFloor(page, buildingSettings)
}

/** Most of the sales are MLS style Condominium: suggest it as a condo building. */
export function looksLikeBuilding(condoSales: number, soldCount: number): boolean {
  return condoSales > 0 && condoSales * 2 >= soldCount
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
    aggregates?: {
      address?: { neighborhood?: Record<string, number> }
      'address.neighborhood'?: Record<string, number>
    }
  }
  const raw = result.aggregates?.address?.neighborhood ?? result.aggregates?.['address.neighborhood'] ?? {}
  return Object.fromEntries(Object.entries(raw).map(([name, n]) => [name.trim(), Number(n) || 0]))
}

/** Repliers aggregates return at most this many names; more means the list was cut. */
const AGGREGATE_BUCKET_CAP = 1000

/**
 * Sales filed as style Condominium per MLS neighborhood name since `since`.
 * A city with too many names (Miami) is counted one ZIP at a time.
 */
async function condoSalesByName(cityName: string, since: string): Promise<Record<string, number>> {
  const base = {
    city: [mlsPlaceName(cityName)],
    class: [RplClass.condo],
    style: ['Condominium'],
    status: [RplStatus.U],
    lastStatus: [RplLastStatus.Sld],
    minSoldDate: since,
    boardId: config.settings.defaults.boardId,
    listings: false,
    resultsPerPage: 1,
  }
  const count = async (extra: Record<string, unknown>, field: 'neighborhood' | 'zip') => {
    const result = (await repliersListings.search(
      { ...base, ...extra, aggregates: `address.${field}` } as unknown as Parameters<typeof repliersListings.search>[0],
      false,
    )) as unknown as { aggregates?: { address?: Record<string, Record<string, number>> } }
    return result.aggregates?.address?.[field] ?? {}
  }
  const add = (into: Record<string, number>, from: Record<string, number>) => {
    for (const [name, n] of Object.entries(from)) into[name.trim()] = (into[name.trim()] ?? 0) + (Number(n) || 0)
  }
  const out: Record<string, number> = {}
  const all = await count({}, 'neighborhood')
  if (Object.keys(all).length < AGGREGATE_BUCKET_CAP) {
    add(out, all)
    return out
  }
  for (const zip of Object.keys(await count({}, 'zip'))) add(out, await count({ zip: [zip] }, 'neighborhood'))
  return out
}

export function statsFor(
  names: string[],
  active: Record<string, number>,
  sold: Map<string, Sale[]>,
  condo: Record<string, number>,
  since12m: string,
) {
  const sales = names.flatMap((n) => sold.get(n) ?? [])
  const recent = sales.filter((s) => s.date >= since12m).map((s) => s.price)
  return {
    activeCount: names.reduce((sum, n) => sum + (active[n] ?? 0), 0),
    soldCount12m: recent.length,
    medianSoldPrice12m: median(recent),
    soldCountLong: sales.length,
    medianSoldPriceLong: median(sales.map((s) => s.price)),
    condoSalesLong: names.reduce((sum, n) => sum + (condo[n] ?? 0), 0),
  }
}

function monthsBefore(now: Date, months: number): string {
  const d = new Date(now)
  d.setUTCMonth(d.getUTCMonth() - months)
  return d.toISOString().slice(0, 10)
}

/**
 * Make sure each old Sierra condo page in this city exists at its old address.
 * Its MLS names move off any unreviewed suggestion that already had them.
 */
async function seedLegacySierraCondoPages(citySlug: string, city: { name: string; county?: string }): Promise<void> {
  for (const legacy of LEGACY_SIERRA_CONDO_PAGES.filter((p) => p.citySlug === citySlug)) {
    if (await NeighborhoodPageModel.exists({ citySlug, slug: legacy.slug })) {
      // Already there (seeded before, or a suggestion took the slug): mark it.
      await NeighborhoodPageModel.updateOne({ citySlug, slug: legacy.slug }, { $set: { legacySierra: true } })
      continue
    }
    if (legacy.mlsNames.length) {
      await NeighborhoodPageModel.updateMany(
        { citySlug, status: 'suggested' },
        { $pull: { mlsNames: { $in: legacy.mlsNames } } },
      )
      await NeighborhoodPageModel.deleteMany({ citySlug, status: 'suggested', mlsNames: { $size: 0 } })
    }
    await NeighborhoodPageModel.create({
      citySlug,
      cityName: city.name,
      county: city.county,
      name: legacy.name,
      slug: legacy.slug,
      mlsNames: legacy.mlsNames,
      kind: 'building',
      legacySierra: true,
      status: 'suggested',
    })
  }
}

/** Cities with an old Sierra condo page that are not in activeCities. */
export function legacyOnlyCities(): Array<{ name: string; county?: string }> {
  const active = new Set(activeCities.map((c) => slugify(c.name)))
  const extra = [...new Set(LEGACY_SIERRA_CONDO_PAGES.map((p) => p.citySlug))].filter((s) => !active.has(s))
  return extra.map((s) => ({
    name: s
      .split('-')
      .map((w) => w[0]!.toUpperCase() + w.slice(1))
      .join(' '),
  }))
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
  const buildingSettings = await getCondoBuildingPagesSettings()
  const since12m = monthsBefore(now, 12)
  const sinceLong = monthsBefore(now, Math.max(12, buildingSettings.months))
  const [active, sold, condo] = await Promise.all([
    activeCountsByName(city.name),
    salesByName(mlsPlaceName(city.name), sinceLong),
    condoSalesByName(city.name, sinceLong),
  ])
  const names = [...new Set([...Object.keys(active), ...sold.keys()])].filter(Boolean)

  await seedLegacySierraCondoPages(citySlug, city)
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
  // Unreviewed pages follow the data on neighborhood vs condo building; a
  // reviewed page keeps the kind a person gave it.
  const pages = await NeighborhoodPageModel.find({ citySlug }).lean<INeighborhoodPage[]>()
  let updated = 0
  for (const page of pages) {
    const stats = statsFor(page.mlsNames, active, sold, condo, since12m)
    const kind =
      page.status === 'suggested' && !page.legacySierra
        ? looksLikeBuilding(stats.condoSalesLong, stats.soldCountLong)
          ? 'building'
          : 'neighborhood'
        : (page.kind ?? 'neighborhood')
    await NeighborhoodPageModel.updateOne({ _id: page._id }, { $set: { ...stats, kind, statsUpdatedAt: now } })
    updated++
  }
  return { city: city.name, names: names.length, created, updated }
}

let running: Promise<unknown> | null = null

/** Every active city, one at a time. One run at a time. */
export function syncAllNeighborhoodPages(): Promise<unknown> {
  running ??= (async () => {
    const results: unknown[] = []
    // MLS sales first: every city's sold stats read them. If that fails,
    // keep yesterday's stats rather than count from a half-filled store.
    const buildingSettings = await getCondoBuildingPagesSettings()
    try {
      results.push({
        sales: await syncNeighborhoodSales(monthsBefore(new Date(), Math.max(12, buildingSettings.months))),
      })
    } catch (err) {
      return [{ sales: { error: err instanceof Error ? err.message : String(err) } }]
    }
    for (const city of [...activeCities, ...legacyOnlyCities()]) {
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
  Pick<
    INeighborhoodPage,
    'name' | 'slug' | 'status' | 'kind' | 'writeUp' | 'writeUpStatus' | 'mlsNames' | 'newMlsNames' | 'seoTitle' | 'seoDescription'
  >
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

export const NEIGHBORHOOD_BULK_ACTIONS = [
  'approve',
  'exclude',
  'review',
  'kind-neighborhood',
  'kind-building',
  'approve-write-up',
] as const
export type NeighborhoodBulkAction = (typeof NEIGHBORHOOD_BULK_ACTIONS)[number]

/**
 * One change applied to many pages at once (Admin > Neighborhood Pages bulk
 * bar). "approve-write-up" only touches pages that have a write-up.
 */
export async function bulkUpdateNeighborhoodPages(
  ids: string[],
  action: NeighborhoodBulkAction,
  reviewedBy?: string,
): Promise<{ matched: number; modified: number }> {
  const filter: Record<string, unknown> = { _id: { $in: ids } }
  let update: Record<string, unknown>
  switch (action) {
    case 'approve':
    case 'exclude':
      update = { status: action === 'approve' ? 'approved' : 'excluded', reviewedBy, reviewedAt: new Date() }
      break
    case 'review':
      update = { status: 'suggested' }
      break
    case 'kind-neighborhood':
    case 'kind-building':
      update = { kind: action === 'kind-building' ? 'building' : 'neighborhood' }
      break
    case 'approve-write-up':
      filter['writeUp'] = { $nin: [null, ''] }
      update = { writeUpStatus: 'approved' }
      break
  }
  const result = await NeighborhoodPageModel.updateMany(filter, { $set: update })
  return { matched: result.matchedCount, modified: result.modifiedCount }
}

// ── Reads ──────────────────────────────────────────────────────────────────

export async function listNeighborhoodPagesForAdmin(filter: {
  citySlug?: string
  status?: string
  kind?: string
  qualifies?: boolean
  q?: string
}): Promise<{
  pages: Array<INeighborhoodPage & { meetsFloors: boolean; indexable: boolean }>
  settings: NeighborhoodPagesSettings
  buildingSettings: CondoBuildingPagesSettings
}> {
  const [settings, buildingSettings] = await Promise.all([
    getNeighborhoodPagesSettings(),
    getCondoBuildingPagesSettings(),
  ])
  const query: Record<string, unknown> = {}
  if (filter.citySlug) query['citySlug'] = filter.citySlug
  if (filter.status) query['status'] = filter.status
  // Pages saved before condo buildings existed have no kind: they are neighborhoods.
  if (filter.kind === 'building') query['kind'] = 'building'
  if (filter.kind === 'neighborhood') query['kind'] = { $ne: 'building' }
  if (filter.q) {
    const rx = { $regex: filter.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' }
    query['$or'] = [{ name: rx }, { mlsNames: rx }]
  }
  if (filter.qualifies) {
    const neighborhoodFloor = {
      kind: { $ne: 'building' },
      medianSoldPrice12m: { $gte: settings.minMedianPrice },
      activeCount: { $gte: settings.minActive },
    }
    const buildingFloor = {
      kind: 'building',
      medianSoldPriceLong: { $gt: buildingSettings.minMedianPrice },
      soldCountLong: { $gte: buildingSettings.minSales },
    }
    query['$and'] = [{ $or: [neighborhoodFloor, buildingFloor] }]
  }
  const pages = await NeighborhoodPageModel.find(query)
    .sort({ cityName: 1, activeCount: -1 })
    .limit(2000)
    .lean<INeighborhoodPage[]>()
  return {
    settings,
    buildingSettings,
    pages: pages.map((p) => ({
      ...p,
      meetsFloors: meetsFloors(p, settings, buildingSettings),
      indexable: isIndexable(p, settings, buildingSettings),
    })),
  }
}

/** Public: an approved page, or null. */
export async function getPublicNeighborhoodPage(citySlug: string, slug: string) {
  const page = await NeighborhoodPageModel.findOne({ citySlug, slug, status: 'approved' }).lean<INeighborhoodPage>()
  if (!page) return null
  const [settings, buildingSettings] = await Promise.all([
    getNeighborhoodPagesSettings(),
    getCondoBuildingPagesSettings(),
  ])
  if (!isPublic(page, buildingSettings)) return null
  return publicShape(page, settings, buildingSettings)
}

/** Public: approved pages in a city (for city-page links), biggest first. */
export async function listPublicNeighborhoodPages(citySlug?: string) {
  const [settings, buildingSettings] = await Promise.all([
    getNeighborhoodPagesSettings(),
    getCondoBuildingPagesSettings(),
  ])
  const pages = await NeighborhoodPageModel.find({ status: 'approved', ...(citySlug ? { citySlug } : {}) })
    .sort({ activeCount: -1 })
    .lean<INeighborhoodPage[]>()
  return pages.filter((p) => isPublic(p, buildingSettings)).map((p) => publicShape(p, settings, buildingSettings))
}

function publicShape(
  page: INeighborhoodPage,
  settings: NeighborhoodPagesSettings,
  buildingSettings: CondoBuildingPagesSettings,
) {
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
    kind: page.kind ?? 'neighborhood',
    soldCountLong: page.soldCountLong ?? 0,
    medianSoldPriceLong: page.medianSoldPriceLong ?? null,
    salesWindowMonths: buildingSettings.months,
    writeUp: page.writeUpStatus === 'approved' ? (page.writeUp ?? null) : null,
    seoTitle: page.seoTitle || null,
    seoDescription: page.seoDescription || null,
    indexable: isIndexable(page, settings, buildingSettings),
    updatedAt: page.updatedAt,
  }
}
