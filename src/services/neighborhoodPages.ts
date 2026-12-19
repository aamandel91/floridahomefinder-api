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
import mongoose from 'mongoose'
import config from '../config.js'
import { activeCities, activeCounties, mlsPlaceName, slugify } from '../config/activeMarkets.js'
import { LEGACY_SIERRA_CONDO_PAGES } from '../config/legacySierraCondoPages.js'
import { NeighborhoodPageModel, type INeighborhoodPage } from '../models/NeighborhoodPage.js'
import { RplClass, RplLastStatus, RplStandardStatus, RplStatus, RplType } from '../types/repliers.js'
import { boundaryMapParam, type Boundary } from '../lib/neighborhoodBoundary.js'
import { findMasters } from '../lib/neighborhoodMasters.js'
import { neighborhoodSlug, suggestNeighborhoodGroups } from '../lib/neighborhoodNames.js'
import { adminSettingsService, repliersListings } from './instances.js'
import { salesByName, syncNeighborhoodSales, type Sale } from './neighborhoodSales.js'
import { syncSchoolZonePages } from './schoolZonePages.js'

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

/**
 * MLS names match without regard to capitals: Repliers aggregates send
 * "Heron Bay Two" while the listings and sales say "HERON BAY TWO", and a
 * page can hold both spellings (each counted once).
 */
function sameNames(names: string[]): Set<string> {
  return new Set(names.map((n) => n.trim().toLowerCase()))
}

function sumFor(wanted: Set<string>, counts: Record<string, number>): number {
  let sum = 0
  for (const [name, n] of Object.entries(counts)) if (wanted.has(name.trim().toLowerCase())) sum += n
  return sum
}

function salesFor(wanted: Set<string>, sold: Map<string, Sale[]>): Sale[] {
  const out: Sale[] = []
  for (const [name, list] of sold) if (wanted.has(name.trim().toLowerCase())) out.push(...list)
  return out
}

function statsFromSales(activeCount: number, sales: Sale[], condoSalesLong: number, since12m: string) {
  const recent = sales.filter((s) => s.date >= since12m).map((s) => s.price)
  return {
    activeCount,
    soldCount12m: recent.length,
    medianSoldPrice12m: median(recent),
    soldCountLong: sales.length,
    medianSoldPriceLong: median(sales.map((s) => s.price)),
    condoSalesLong,
  }
}

export function statsFor(
  names: string[],
  active: Record<string, number>,
  sold: Map<string, Sale[]>,
  condo: Record<string, number>,
  since12m: string,
) {
  const wanted = sameNames(names)
  return statsFromSales(sumFor(wanted, active), salesFor(wanted, sold), sumFor(wanted, condo), since12m)
}

/** Most sales a drawn sub-neighborhood's stats read (10 pages of 100). */
const DRAWN_SALE_PAGES = 10

/**
 * Stats for a sub-neighborhood drawn on the map: the homes for sale and the
 * sales inside its outline, straight from the MLS (both boards; a sale on
 * both counts once). A few calls per drawn page.
 */
async function drawnStats(boundary: Boundary, since12m: string, sinceLong: string) {
  type Res = { count?: number; listings?: Array<{ mlsNumber?: string; soldPrice?: unknown; soldDate?: unknown }> }
  const map = boundaryMapParam(boundary)
  const base = { map, type: [RplType.Sale], boardId: config.settings.defaults.boardId }
  const search = (params: Record<string, unknown>) =>
    repliersListings.search({ ...base, ...params } as unknown as Parameters<typeof repliersListings.search>[0], false) as unknown as Promise<Res>
  const active = await search({
    standardStatus: [RplStandardStatus.Active, RplStandardStatus.ComingSoon],
    listings: false,
    resultsPerPage: 1,
  })
  const sales: Sale[] = []
  const seen = new Set<string>()
  for (let pageNum = 1; pageNum <= DRAWN_SALE_PAGES; pageNum++) {
    const res = await search({
      status: [RplStatus.U],
      lastStatus: [RplLastStatus.Sld],
      minSoldDate: sinceLong,
      resultsPerPage: 100,
      pageNum,
      fields: 'mlsNumber,soldPrice,soldDate',
    })
    for (const l of res.listings ?? []) {
      const price = Number(l.soldPrice)
      const date = String(l.soldDate ?? '').slice(0, 10)
      if (!(price > 0) || !date || (l.mlsNumber && seen.has(l.mlsNumber))) continue
      if (l.mlsNumber) seen.add(l.mlsNumber)
      sales.push({ price, date })
    }
    if ((res.listings ?? []).length < 100) break
  }
  return statsFromSales(Number(active.count ?? 0), sales, 0, since12m)
}

/** Refresh a drawn sub-neighborhood's counts now. */
export async function refreshDrawnStats(page: Pick<INeighborhoodPage, '_id' | 'boundary'>, now = new Date()): Promise<void> {
  if (!page.boundary) return
  const buildingSettings = await getCondoBuildingPagesSettings()
  const stats = await drawnStats(page.boundary, monthsBefore(now, 12), monthsBefore(now, Math.max(12, buildingSettings.months)))
  await NeighborhoodPageModel.updateOne({ _id: page._id }, { $set: { ...stats, statsUpdatedAt: now } })
}

/** One city's MLS counts for a sync run, shared with the master-community pass. */
type CityData = { active: Record<string, number>; sold: Map<string, Sale[]> }
type SyncCache = Map<string, CityData>

async function cityData(cityName: string, sinceLong: string, cache: SyncCache): Promise<CityData> {
  const key = cityName.toLowerCase()
  let data = cache.get(key)
  if (!data) {
    const [active, sold] = await Promise.all([activeCountsByName(cityName), salesByName(mlsPlaceName(cityName), sinceLong)])
    data = { active, sold }
    cache.set(key, data)
  }
  return data
}

/**
 * Admin group changes reuse a city's MLS counts for a few minutes, so a run
 * of "Put under a master" / ✕ / "Make it the master" in one city reads the
 * MLS once instead of on every click. The nightly sync keeps its own cache.
 */
const ADMIN_CITY_CACHE_MS = 10 * 60 * 1000
let adminCache: { at: number; data: SyncCache } = { at: 0, data: new Map() }
function adminCityCache(now = Date.now()): SyncCache {
  if (now - adminCache.at > ADMIN_CITY_CACHE_MS) adminCache = { at: now, data: new Map() }
  return adminCache.data
}

/**
 * A master community's stats cover its own MLS names plus every
 * sub-neighborhood's, in whichever city each one is filed. Its floor and
 * counts use these. Condo sales stay its own (they only pick a page's kind).
 */
export async function refreshMasterStats(masterId: unknown, cache: SyncCache = adminCityCache(), now = new Date()): Promise<void> {
  const master = await NeighborhoodPageModel.findById(masterId).lean<INeighborhoodPage>()
  if (!master) return
  // A drawn sub's homes are already under the master's MLS names: not counted twice.
  const kids = await NeighborhoodPageModel.find({ parentId: master._id, boundary: null }).lean<INeighborhoodPage[]>()
  const buildingSettings = await getCondoBuildingPagesSettings()
  const since12m = monthsBefore(now, 12)
  const sinceLong = monthsBefore(now, Math.max(12, buildingSettings.months))
  const byCity = new Map<string, string[]>()
  for (const p of [master, ...kids]) byCity.set(p.cityName, [...(byCity.get(p.cityName) ?? []), ...p.mlsNames])
  let activeCount = 0
  const sales: Sale[] = []
  // A group in two cities reads both at once.
  await Promise.all([...byCity.keys()].map((cityName) => cityData(cityName, sinceLong, cache)))
  for (const [cityName, names] of byCity) {
    const { active, sold } = await cityData(cityName, sinceLong, cache)
    const wanted = sameNames(names)
    activeCount += sumFor(wanted, active)
    sales.push(...salesFor(wanted, sold))
  }
  const stats = statsFromSales(activeCount, sales, master.condoSalesLong ?? 0, since12m)
  await NeighborhoodPageModel.updateOne({ _id: master._id }, { $set: { ...stats, statsUpdatedAt: now } })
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
      // A sync-made master has no MLS names of its own: it stays.
      await NeighborhoodPageModel.deleteMany({ citySlug, status: 'suggested', mlsNames: { $size: 0 }, autoMaster: { $ne: true } })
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

/** Lower-case words a master matches: its match words, else its own name. */
function wordsOf(master: INeighborhoodPage): string[] {
  const words = master.matchWords?.length ? master.matchWords : [master.name]
  return words.map((w) => w.trim().toLowerCase()).filter((w) => w.length >= 3)
}

/** Masters whose group covers this city (the master's own city or a sub's). */
async function mastersCovering(cityName: string): Promise<INeighborhoodPage[]> {
  const masterIds = await NeighborhoodPageModel.distinct('parentId', { parentId: { $ne: null } })
  const subCities = await NeighborhoodPageModel.distinct('parentId', { parentId: { $in: masterIds }, cityName })
  return NeighborhoodPageModel.find({
    _id: { $in: masterIds },
    $or: [{ cityName }, { _id: { $in: subCities } }],
  }).lean<INeighborhoodPage[]>()
}

/** The master whose match words appear in one of these names (longest words win). */
function masterFor(names: string[], masters: INeighborhoodPage[]): INeighborhoodPage | null {
  const lower = names.map((n) => ` ${n.toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `)
  let best: { master: INeighborhoodPage; len: number } | null = null
  for (const master of masters) {
    for (const word of wordsOf(master)) {
      const w = ` ${word.replace(/[^a-z0-9]+/g, ' ').trim()} `
      if (lower.some((n) => n.includes(w)) && (!best || w.length > best.len)) best = { master, len: w.length }
    }
  }
  return best?.master ?? null
}

/**
 * Put every page in the group's cities whose name or MLS names have the
 * master's match words under it (admin "Add every match" button). Pages
 * already under a master, masters and excluded pages stay as they are.
 */
export async function attachMatchingPages(masterId: string): Promise<{ added: number } | { error: string }> {
  const found = await matchingPageIds(masterId)
  if ('error' in found) return found
  if (!found.ids.length) return { added: 0 }
  const result = await setNeighborhoodParent(found.ids, masterId)
  return 'error' in result ? result : { added: result.modified }
}

/** The pages "Add every match now" would put under this master (also what an MCP preview shows). */
export async function matchingPageIds(masterId: string): Promise<{ ids: string[] } | { error: string }> {
  const master = await NeighborhoodPageModel.findById(masterId).lean<INeighborhoodPage>()
  if (!master) return { error: 'Master community not found' }
  if (master.parentId) return { error: `"${master.name}" is itself under a master community` }
  const subs = await NeighborhoodPageModel.find({ parentId: master._id }, { cityName: 1 }).lean<INeighborhoodPage[]>()
  const cities = [...new Set([master.cityName, ...subs.map((s) => s.cityName)])]
  const masterIds = (await NeighborhoodPageModel.distinct('parentId', { parentId: { $ne: null } })).map(String)
  const candidates = await NeighborhoodPageModel.find({
    cityName: { $in: cities },
    parentId: null,
    status: { $ne: 'excluded' },
    _id: { $ne: master._id },
  }).lean<INeighborhoodPage[]>()
  const ids = candidates
    .filter((p) => !masterIds.includes(String(p._id)) && masterFor([p.name, ...p.mlsNames], [master]))
    .map((p) => String(p._id))
  return { ids }
}

export async function syncCityNeighborhoods(
  city: { name: string; county?: string },
  now = new Date(),
  cache: SyncCache = new Map(),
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
  cache.set(city.name.toLowerCase(), { active, sold })
  const names = [...new Set([...Object.keys(active), ...sold.keys()])].filter(Boolean)

  await seedLegacySierraCondoPages(citySlug, city)
  const existing = await NeighborhoodPageModel.find({ citySlug }).lean<INeighborhoodPage[]>()
  const owner = new Map<string, INeighborhoodPage>()
  for (const page of existing) for (const n of page.mlsNames) owner.set(n.toLowerCase(), page)

  // Names not on any page yet get grouped into suggestions.
  const loose = names.filter((n) => !owner.has(n.toLowerCase()))
  const masters = await mastersCovering(city.name)
  let created = 0
  for (const group of suggestNeighborhoodGroups(loose, active)) {
    const slug = neighborhoodSlug(group.label)
    const match = existing.find((p) => p.slug === slug)
    // A new name with a master's match words ("... at Heron Bay") goes under that master.
    const master = masterFor([group.label, ...group.raw], masters)
    if (match && match.status === 'suggested') {
      await NeighborhoodPageModel.updateOne(
        { _id: match._id },
        {
          $addToSet: { mlsNames: { $each: group.raw } },
          ...(master && !match.parentId && String(master._id) !== String(match._id)
            ? { $set: { parentId: master._id, parentSource: 'admin' } }
            : {}),
        },
      )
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
      ...(master ? { parentId: master._id, parentSource: 'admin', ownPage: false } : {}),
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
    if (page.boundary) {
      // Drawn on the map: its homes are the ones inside the outline.
      try {
        const stats = await drawnStats(page.boundary, since12m, sinceLong)
        await NeighborhoodPageModel.updateOne({ _id: page._id }, { $set: { ...stats, statsUpdatedAt: now } })
        updated++
      } catch (err) {
        console.warn(`[neighborhood-pages] drawn page ${page.slug} stats failed; kept yesterday's`, err)
      }
      continue
    }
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

/** City and county names: never a master neighborhood ("Mayfair At Parkland" is Mayfair). */
const PLACE_NAMES = [...activeCities.map((c) => c.name), ...activeCounties, ...legacyOnlyCities().map((c) => c.name)]

/**
 * Put each neighborhood in the city under its master community, read from
 * the MLS names (lib/neighborhoodMasters). Only pages the sync placed itself
 * move: a person's choice in admin ('admin') stays, and so do condo
 * buildings, excluded pages and masters a person built. A name found inside
 * several other names ("Polo Club") becomes a new master page.
 */
export async function groupCityMasters(city: { name: string; county?: string }): Promise<{
  city: string
  subs: number
  newMasters: number
}> {
  const citySlug = slugify(city.name)
  const pages = await NeighborhoodPageModel.find({ citySlug }).lean<INeighborhoodPage[]>()
  const adminKids = new Set(
    (await NeighborhoodPageModel.distinct('parentId', { parentId: { $ne: null }, parentSource: { $ne: 'auto' } })).map(String),
  )
  const grouped = pages.filter((p) => p.status !== 'excluded' && p.kind !== 'building' && !p.legacySierra && !p.boundary)
  // A page a person placed keeps its place; names that belong with it follow it to its master.
  const placedByAdmin = (p: INeighborhoodPage) => p.parentSource === 'admin' || (!!p.parentId && p.parentSource !== 'auto')
  const candidates = grouped.filter((p) => !placedByAdmin(p))
  const byId = new Map(pages.map((p) => [String(p._id), p]))
  const { masterOf, newMasters } = findMasters(
    grouped.map((p) => ({
      id: String(p._id),
      name: p.name,
      mlsNames: p.mlsNames,
      homes: (p.activeCount ?? 0) + (p.soldCountLong ?? 0),
    })),
    PLACE_NAMES,
  )
  const created = new Map<string, mongoose.Types.ObjectId>()
  for (const [key, name] of newMasters) {
    const slug = neighborhoodSlug(name)
    const found =
      (await NeighborhoodPageModel.findOne({ citySlug, autoMasterKey: key }, { _id: 1 }).lean<INeighborhoodPage>()) ??
      (await NeighborhoodPageModel.findOne({ citySlug, slug, parentId: null }, { _id: 1 }).lean<INeighborhoodPage>())
    const id =
      found?._id ??
      (
        await NeighborhoodPageModel.create({
          citySlug,
          cityName: city.name,
          county: city.county,
          name,
          slug: await uniqueSlug(citySlug, slug),
          mlsNames: [],
          status: 'suggested',
          kind: 'neighborhood',
          autoMaster: true,
          autoMasterKey: key,
        })
      )._id
    created.set(key, id as mongoose.Types.ObjectId)
  }
  const ops = []
  let subs = 0
  for (const p of candidates) {
    const to = masterOf.get(String(p._id))
    // A master a person built keeps its own place at the top.
    let target = adminKids.has(String(p._id)) ? undefined : to?.startsWith('new:') ? created.get(to) : to
    const placed = target ? byId.get(String(target)) : undefined
    if (placed?.parentId && placedByAdmin(placed)) target = placed.parentId
    if (target && String(target) === String(p._id)) target = undefined
    if (target) {
      subs++
      if (String(p.parentId) === String(target)) continue
      ops.push({
        updateOne: {
          filter: { _id: p._id },
          update: { $set: { parentId: new mongoose.Types.ObjectId(String(target)), parentSource: 'auto', ownPage: false } },
        },
      })
    } else if (p.parentSource === 'auto') {
      ops.push({ updateOne: { filter: { _id: p._id }, update: { $set: { parentId: null, parentSource: null } } } })
    }
  }
  if (ops.length) await NeighborhoodPageModel.bulkWrite(ops)
  // A sync-made master with nothing under it any more goes, unless a person worked on it.
  const masters = new Set((await NeighborhoodPageModel.distinct('parentId', { parentId: { $ne: null } })).map(String))
  const empty = pages.filter(
    (p) => p.autoMaster && p.status === 'suggested' && !p.writeUp && !masters.has(String(p._id)),
  )
  if (empty.length) await NeighborhoodPageModel.deleteMany({ _id: { $in: empty.map((p) => p._id) } })
  return { city: city.name, subs, newMasters: newMasters.size }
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
    const cache: SyncCache = new Map()
    for (const city of [...activeCities, ...legacyOnlyCities()]) {
      try {
        results.push(await syncCityNeighborhoods(city, new Date(), cache))
        results.push(await groupCityMasters(city))
      } catch (err) {
        results.push({ city: city.name, error: err instanceof Error ? err.message : String(err) })
      }
    }
    // One page per master (Andy 2026-12-18): only a sub drawn on the map keeps its own page.
    await NeighborhoodPageModel.updateMany(
      { parentId: { $ne: null }, ownPage: true, boundary: null },
      { $set: { ownPage: false } },
    )
    // Master communities last: they add up sub-neighborhoods from any city.
    const masters: unknown[] = await NeighborhoodPageModel.distinct('parentId', { parentId: { $ne: null } })
    for (const masterId of masters) {
      try {
        await refreshMasterStats(masterId, cache)
      } catch (err) {
        results.push({ master: String(masterId), error: err instanceof Error ? err.message : String(err) })
      }
    }
    // School attendance zone pages ride the same nightly run (same MLS window).
    try {
      results.push({ schoolZones: await syncSchoolZonePages() })
    } catch (err) {
      results.push({ schoolZones: { error: err instanceof Error ? err.message : String(err) } })
    }
    return results
  })().finally(() => {
    running = null
  })
  return running
}

// ── Admin edits ────────────────────────────────────────────────────────────

/**
 * The page a merge leaves (Andy 2026-12-18): chosen before anything merges,
 * so nobody has to go back and fix the name and details after.
 */
export type MergeFinalPage = Pick<NeighborhoodPageEdit, 'slug' | 'kind' | 'writeUp' | 'writeUpStatus' | 'seoTitle' | 'seoDescription'> & {
  name: string
}

export async function mergeNeighborhoodPages(
  targetId: string,
  sourceIds: string[],
  final: MergeFinalPage,
  reviewedBy?: string,
): Promise<INeighborhoodPage | { error: string } | null> {
  const sources = await NeighborhoodPageModel.find({ _id: { $in: sourceIds } }).lean<INeighborhoodPage[]>()
  const target = await NeighborhoodPageModel.findById(targetId)
  if (!target) return null
  // A page drawn on the map has no MLS names to merge: it stays as it is.
  const others = target.boundary
    ? []
    : sources.filter((s) => String(s._id) !== String(target._id) && s.citySlug === target.citySlug && !s.boundary)
  // The final URL may be one of the merged pages' (they go away); any other page's is refused before anything changes.
  if (final.slug && final.slug !== target.slug) {
    const taken = await NeighborhoodPageModel.exists({
      citySlug: target.citySlug,
      slug: final.slug,
      _id: { $nin: [target._id, ...others.map((o) => o._id)] },
    })
    if (taken) return { error: 'Another page in this city already uses that URL' }
  }
  target.mlsNames = [...new Set([...target.mlsNames, ...others.flatMap((s) => s.mlsNames)])]
  target.activeCount += others.reduce((sum, s) => sum + (s.activeCount ?? 0), 0)
  // Their old addresses redirect to the page kept (AgentLoft does the same).
  target.formerSlugs = [
    ...(target.formerSlugs ?? []),
    ...others.flatMap((s) => [{ citySlug: s.citySlug, slug: s.slug }, ...(s.formerSlugs ?? [])]),
  ]
  const gone = others.map((s) => s._id)
  // A merged-away page's place under a master, or its sub-neighborhoods, move to the page kept.
  if (!target.parentId) target.parentId = others.find((s) => s.parentId)?.parentId ?? null
  if (target.parentId && [...gone, target._id].some((g) => String(g) === String(target.parentId))) target.parentId = null
  await target.save()
  await NeighborhoodPageModel.updateMany(
    { parentId: { $in: gone }, _id: { $ne: target._id } },
    { $set: { parentId: target.parentId ? null : target._id } },
  )
  await NeighborhoodPageModel.deleteMany({ _id: { $in: gone } })
  // The name and details picked for the page kept. A merged page's old URL
  // taken by the kept page is no longer a redirect.
  const kept = await updateNeighborhoodPage(String(target._id), final, reviewedBy)
  if (final.slug) {
    await NeighborhoodPageModel.updateOne(
      { _id: target._id },
      { $pull: { formerSlugs: { citySlug: target.citySlug, slug: final.slug } } },
    )
  }
  if (target.parentId) {
    await refreshMasterStats(target.parentId).catch((err) =>
      console.warn('[neighborhood-pages] master stats refresh failed; nightly sync will redo it', err),
    )
  }
  if (kept && 'error' in kept) return kept
  return (await NeighborhoodPageModel.findById(target._id).lean<INeighborhoodPage>())!
}

/**
 * Put pages under a master community (any city), or take them off with
 * parentId null. One level: a master can't sit under another master, and a
 * page with sub-neighborhoods can't become one.
 */
export async function setNeighborhoodParent(
  ids: string[],
  parentId: string | null,
): Promise<{ modified: number } | { error: string }> {
  const pages = await NeighborhoodPageModel.find({ _id: { $in: ids } }).lean<INeighborhoodPage[]>()
  const oldParents = [...new Set(pages.map((p) => p.parentId && String(p.parentId)).filter(Boolean))] as string[]
  if (parentId) {
    if (ids.includes(parentId)) return { error: 'A page cannot be its own master community' }
    const parent = await NeighborhoodPageModel.findById(parentId).lean<INeighborhoodPage>()
    if (!parent) return { error: 'Master community not found' }
    // Switching the master: the new one may sit under a page that is moving under it.
    const parentMoves = parent.parentId && ids.includes(String(parent.parentId))
    if (parent.parentId && !parentMoves) return { error: `"${parent.name}" is itself under a master community` }
    // A page with sub-neighborhoods can only move if they all move with it.
    const left = await NeighborhoodPageModel.find(
      { parentId: { $in: pages.map((p) => p._id) }, _id: { $nin: [...ids, parentId] } },
      { parentId: 1 },
    ).lean<INeighborhoodPage[]>()
    if (left.length) {
      const names = pages.filter((p) => left.some((k) => String(k.parentId) === String(p._id))).map((p) => p.name)
      return { error: `${names.join(', ')} already has sub-neighborhoods, so it can't go under another master` }
    }
    if (parentMoves) await NeighborhoodPageModel.updateOne({ _id: parent._id }, { $set: { parentId: null } })
  }
  // One page per master (Andy 2026-12-18): a sub's URL redirects into its
  // master. Marked 'admin' so the nightly grouping leaves the choice alone,
  // including "Take off master" (no parent, still 'admin').
  const result = await NeighborhoodPageModel.bulkWrite(
    pages.map((p) => ({
      updateOne: {
        filter: { _id: p._id },
        update: {
          $set: {
            parentId: parentId ? new mongoose.Types.ObjectId(parentId) : null,
            parentSource: 'admin',
            // A drawn sub keeps its own page; any other sub folds into its master.
            ownPage: !!p.boundary,
          },
        },
      },
    })),
  )
  // Counts follow now; if the MLS is busy, the nightly sync catches up.
  try {
    const cache = adminCityCache()
    for (const id of new Set([...oldParents, ...(parentId ? [parentId] : [])])) await refreshMasterStats(id, cache)
    // A page taken off its master gets its own counts back.
    if (!parentId) await refreshOwnStats(pages, cache)
  } catch (err) {
    console.warn('[neighborhood-pages] master stats refresh failed; nightly sync will redo it', err)
  }
  return { modified: result.modifiedCount }
}

/** Own-name stats for these pages (as the nightly sync would set them). */
async function refreshOwnStats(pages: INeighborhoodPage[], cache: SyncCache, now = new Date()): Promise<void> {
  const masters = new Set((await NeighborhoodPageModel.distinct('parentId', { parentId: { $ne: null } })).map(String))
  const buildingSettings = await getCondoBuildingPagesSettings()
  const since12m = monthsBefore(now, 12)
  const sinceLong = monthsBefore(now, Math.max(12, buildingSettings.months))
  for (const page of pages) {
    if (masters.has(String(page._id))) continue
    if (page.boundary) {
      await refreshDrawnStats(page, now)
      continue
    }
    const { active, sold } = await cityData(page.cityName, sinceLong, cache)
    const wanted = sameNames(page.mlsNames)
    const stats = statsFromSales(sumFor(wanted, active), salesFor(wanted, sold), page.condoSalesLong ?? 0, since12m)
    await NeighborhoodPageModel.updateOne({ _id: page._id }, { $set: { ...stats, statsUpdatedAt: now } })
  }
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

/**
 * A sub-neighborhood drawn on the map under a master (Andy 2026-12-18): its
 * own page at /{city}/{slug} with the homes inside the outline, linked from
 * the master. It starts approved (a person drew it); the master's page and
 * counts stay as they are.
 */
export async function createDrawnSubPage(
  parentId: string,
  name: string,
  boundary: Boundary,
  reviewedBy?: string,
): Promise<INeighborhoodPage | { error: string }> {
  const master = await NeighborhoodPageModel.findById(parentId).lean<INeighborhoodPage>()
  if (!master) return { error: 'Master neighborhood not found' }
  if (master.parentId) return { error: `"${master.name}" is itself under a master, so draw this under that master` }
  if (master.boundary) return { error: 'A drawn page cannot have pages drawn under it' }
  const doc = await NeighborhoodPageModel.create({
    citySlug: master.citySlug,
    cityName: master.cityName,
    county: master.county,
    name,
    slug: await uniqueSlug(master.citySlug, neighborhoodSlug(name)),
    mlsNames: [],
    boundary,
    status: 'approved',
    kind: 'neighborhood',
    parentId: master._id,
    parentSource: 'admin',
    ownPage: true,
    reviewedBy,
    reviewedAt: new Date(),
  })
  try {
    await refreshDrawnStats(doc)
  } catch (err) {
    console.warn('[neighborhood-pages] drawn page stats failed; nightly sync will fill them', err)
  }
  return (await NeighborhoodPageModel.findById(doc._id).lean<INeighborhoodPage>())!
}

export type NeighborhoodPageEdit = Partial<
  Pick<
    INeighborhoodPage,
    | 'name'
    | 'slug'
    | 'status'
    | 'kind'
    | 'writeUp'
    | 'writeUpStatus'
    | 'mlsNames'
    | 'newMlsNames'
    | 'seoTitle'
    | 'seoDescription'
    | 'ownPage'
    | 'matchWords'
    | 'boundary'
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
  if (edit.slug && edit.slug !== page.slug) {
    page.formerSlugs = [...(page.formerSlugs ?? []), { citySlug: page.citySlug, slug: page.slug }]
  }
  if (edit.boundary && !page.boundary) return { error: 'Only a page drawn on the map has an outline' }
  Object.assign(page, edit)
  if (edit.status && edit.status !== 'suggested') {
    page.reviewedBy = reviewedBy
    page.reviewedAt = new Date()
  }
  if (edit.boundary) page.markModified('boundary')
  await page.save()
  if (edit.boundary) {
    try {
      await refreshDrawnStats(page)
      return (await NeighborhoodPageModel.findById(page._id).lean<INeighborhoodPage>())!
    } catch (err) {
      console.warn('[neighborhood-pages] drawn page stats failed; nightly sync will fill them', err)
    }
  }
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
  /** master: has sub-neighborhoods; sub: under a master; none: neither. */
  group?: string
  /** Only the sub-neighborhoods of this master. */
  parentId?: string
  /** Most rows to return (default and most: 2,000). */
  limit?: number
}): Promise<{
  pages: Array<
    INeighborhoodPage & {
      meetsFloors: boolean
      indexable: boolean
      parentName: string | null
      parentPath: string | null
      subCount: number
    }
  >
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
  if (filter.parentId) query['parentId'] = filter.parentId
  if (filter.group === 'sub') query['parentId'] = { $ne: null }
  // One page per master (Andy 2026-12-18): masters and pages not in a group.
  if (filter.group === 'pages') query['parentId'] = null
  if (filter.group === 'master' || filter.group === 'none') {
    const masterIds = await NeighborhoodPageModel.distinct('parentId', { parentId: { $ne: null } })
    if (filter.group === 'master') query['_id'] = { $in: masterIds }
    else Object.assign(query, { _id: { $nin: masterIds }, parentId: null })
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
    // Old Sierra condo pages always clear the floor (meetsBuildingFloor).
    const legacyBuilding = { kind: 'building', legacySierra: true }
    query['$and'] = [{ $or: [neighborhoodFloor, buildingFloor, legacyBuilding] }]
  }
  const pages = await NeighborhoodPageModel.find(query)
    .sort({ cityName: 1, activeCount: -1 })
    .limit(Math.min(2000, Math.max(1, filter.limit ?? 2000)))
    .lean<INeighborhoodPage[]>()
  // Master names for sub-neighborhoods, and how many each master has.
  const parentIds = [...new Set(pages.map((p) => p.parentId && String(p.parentId)).filter(Boolean))]
  const parents = await NeighborhoodPageModel.find({ _id: { $in: parentIds } }, { name: 1, cityName: 1, citySlug: 1, slug: 1 }).lean<INeighborhoodPage[]>()
  const parentById = new Map(parents.map((p) => [String(p._id), p]))
  const subCounts = await NeighborhoodPageModel.aggregate<{ _id: unknown; n: number }>([
    { $match: { parentId: { $in: pages.map((p) => p._id) } } },
    { $group: { _id: '$parentId', n: { $sum: 1 } } },
  ])
  const subCountById = new Map(subCounts.map((c) => [String(c._id), c.n]))
  return {
    settings,
    buildingSettings,
    pages: pages.map((p) => {
      const parent = p.parentId ? parentById.get(String(p.parentId)) : undefined
      return {
        ...p,
        meetsFloors: meetsFloors(p, settings, buildingSettings),
        indexable: isIndexable(p, settings, buildingSettings),
        parentName: parent ? `${parent.name} (${parent.cityName})` : null,
        parentPath: parent ? `/${parent.citySlug}/${parent.slug}` : null,
        subCount: subCountById.get(String(p._id)) ?? 0,
      }
    }),
  }
}

/** Public: an approved page, or null. */
export async function getPublicNeighborhoodPage(citySlug: string, slug: string) {
  const [settings, buildingSettings] = await Promise.all([
    getNeighborhoodPagesSettings(),
    getCondoBuildingPagesSettings(),
  ])
  const pathOf = (p: INeighborhoodPage) => `/${p.citySlug}/${p.slug}`
  const page = await NeighborhoodPageModel.findOne({ citySlug, slug }).lean<INeighborhoodPage>()
  // A sub-neighborhood without its own page sends people to its master.
  if (page?.parentId && !page.ownPage && page.status !== 'excluded') {
    const parent = await NeighborhoodPageModel.findOne({ _id: page.parentId, status: 'approved' }).lean<INeighborhoodPage>()
    if (parent && isPublic(parent, buildingSettings)) return { redirectTo: pathOf(parent) }
  }
  if (!page || page.status !== 'approved') {
    // A merged-away page or an old URL redirects to the page that has it now.
    if (!page) {
      const moved = await NeighborhoodPageModel.findOne({
        formerSlugs: { $elemMatch: { citySlug, slug } },
        status: 'approved',
      }).lean<INeighborhoodPage>()
      if (moved && isPublic(moved, buildingSettings)) return { redirectTo: pathOf(moved) }
    }
    return null
  }
  if (!isPublic(page, buildingSettings)) return null
  const [kids, parent] = await Promise.all([
    NeighborhoodPageModel.find({ parentId: page._id }).sort({ activeCount: -1 }).lean<INeighborhoodPage[]>(),
    page.parentId
      ? NeighborhoodPageModel.findOne({ _id: page.parentId, status: 'approved' }).lean<INeighborhoodPage>()
      : null,
  ])
  const link = (p: INeighborhoodPage) => ({
    name: p.name,
    citySlug: p.citySlug,
    cityName: p.cityName,
    slug: p.slug,
    activeCount: p.activeCount,
    medianSoldPrice12m: p.medianSoldPrice12m,
  })
  return {
    ...publicShape(page, settings, buildingSettings),
    // Where its homes are: a master covers every sub-neighborhood's names and cities.
    coverage: {
      cities: [...new Set([page.cityName, ...kids.map((k) => k.cityName)])],
      mlsNames: [...new Set([...page.mlsNames, ...kids.flatMap((k) => k.mlsNames)])],
    },
    // Every sub-neighborhood by name; a link where it has its own page.
    subNeighborhoods: kids
      .filter((k) => k.status !== 'excluded')
      .map((k) => ({ ...link(k), hasPage: !!k.ownPage && k.status === 'approved' && isPublic(k, buildingSettings) })),
    parent: parent && isPublic(parent, buildingSettings) ? link(parent) : null,
  }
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
  // Subs without their own page redirect, so they aren't listed; their master
  // answers for their MLS names (listing pages link to it).
  const folded = await NeighborhoodPageModel.find(
    { parentId: { $in: pages.map((p) => p._id) }, ownPage: { $ne: true } },
    { parentId: 1, mlsNames: 1 },
  ).lean<INeighborhoodPage[]>()
  const foldedNames = new Map<string, string[]>()
  for (const k of folded) foldedNames.set(String(k.parentId), [...(foldedNames.get(String(k.parentId)) ?? []), ...k.mlsNames])
  return pages
    .filter((p) => isPublic(p, buildingSettings) && !(p.parentId && !p.ownPage))
    .map((p) => {
      const shape = publicShape(p, settings, buildingSettings)
      const extra = foldedNames.get(String(p._id))
      return extra ? { ...shape, mlsNames: [...new Set([...shape.mlsNames, ...extra])] } : shape
    })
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
    /** Drawn on the map: its homes are the ones inside this outline. */
    boundary: page.boundary ?? null,
    indexable: isIndexable(page, settings, buildingSettings),
    updatedAt: page.updatedAt,
  }
}
