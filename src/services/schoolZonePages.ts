/**
 * School attendance zone pages from the MLS school fields (Andy 2026-12-18:
 * "one for each elementary, middle, high school ... based on MLS results").
 *
 * Nightly, per active city, two Repliers aggregate calls (homes for sale, and
 * sales in the last 24 months) count every MLS spelling of each school. The
 * spellings are grouped into schools (lib/schoolNames), so a school that only
 * had sales gets its page too, and new spellings join their school by
 * themselves. A school in the LiveBy school index keeps that page's URL.
 */
import config from '../config.js'
import { activeCities, mlsPlaceName, slugify, type CityEntry } from '../config/activeMarkets.js'
import livebySchools from '../data/livebySchools.json' with { type: 'json' }
import {
  SCHOOL_FIELDS,
  SCHOOL_LEVELS,
  levelFromName,
  schoolDisplayName,
  schoolKey,
  schoolSlug,
  shortKeyMerges,
  type SchoolLevel,
} from '../lib/schoolNames.js'
import { SchoolZonePageModel, type ISchoolZonePage } from '../models/SchoolZonePage.js'
import { RplLastStatus, RplStandardStatus, RplStatus, RplType } from '../types/repliers.js'
import { repliersListings } from './instances.js'

export const SOLD_MONTHS = 24
/** A school the LiveBy index knows needs this many homes (for sale + sold) for a page. */
export const MIN_HOMES_KNOWN = 3
/** A school only the MLS names needs more, so one-off typos and out-of-county strays stay out. */
export const MIN_HOMES_MLS_ONLY = 10
/** Aggregates past this many values may be cut: count that city one ZIP at a time. */
const BUCKET_CAP = 100

type LevelCounts = Record<SchoolLevel, Record<string, number>>

export type SchoolCount = { cityName: string; county: string; level: SchoolLevel; name: string; active: number; sold: number }

export type SchoolGroup = {
  key: string
  county: string
  level: SchoolLevel
  spellings: Map<string, number>
  cities: Map<string, { active: number; sold: number }>
  active: number
  sold: number
  /** Short forms merged in ("stoneman douglas"): their spellings find this school next time too. */
  alsoKeys: string[]
}

type LiveBySchool = { slug: string; citySlug: string; county: string; name: string; type?: 'public' | 'charter' | 'private' }

function emptyCounts(): LevelCounts {
  return { elementary: {}, middle: {}, high: {} }
}

/** Spellings of one school (same county, level and key) become one group; short forms join their long form. */
export function groupSchoolCounts(rows: readonly SchoolCount[]): SchoolGroup[] {
  const groups = new Map<string, SchoolGroup>()
  for (const r of rows) {
    const words = schoolKey(r.name)
    if (!words) continue
    const key = `${r.county}|${r.level}|${words}`
    const g = groups.get(key) ?? { key, county: r.county, level: r.level, spellings: new Map(), cities: new Map(), active: 0, sold: 0, alsoKeys: [] }
    g.spellings.set(r.name, (g.spellings.get(r.name) ?? 0) + r.active + r.sold)
    const c = g.cities.get(r.cityName) ?? { active: 0, sold: 0 }
    c.active += r.active
    c.sold += r.sold
    g.cities.set(r.cityName, c)
    g.active += r.active
    g.sold += r.sold
    groups.set(key, g)
  }
  const byCountyLevel = new Map<string, string[]>()
  for (const g of groups.values()) {
    const cl = `${g.county}|${g.level}`
    byCountyLevel.set(cl, [...(byCountyLevel.get(cl) ?? []), g.key.slice(cl.length + 1)])
  }
  for (const [cl, words] of byCountyLevel) {
    for (const [short, long] of shortKeyMerges(words)) {
      const from = groups.get(`${cl}|${short}`)
      const into = groups.get(`${cl}|${long}`)
      if (!from || !into) continue
      for (const [n, c] of from.spellings) into.spellings.set(n, (into.spellings.get(n) ?? 0) + c)
      for (const [n, c] of from.cities) {
        const t = into.cities.get(n) ?? { active: 0, sold: 0 }
        into.cities.set(n, { active: t.active + c.active, sold: t.sold + c.sold })
      }
      into.active += from.active
      into.sold += from.sold
      groups.delete(from.key)
      into.alsoKeys.push(from.key, ...from.alsoKeys)
    }
  }
  return [...groups.values()]
}

function buildLiveByIndex(schools: readonly LiveBySchool[]): Map<string, LiveBySchool> {
  const idx = new Map<string, LiveBySchool>()
  for (const s of schools) {
    const words = schoolKey(s.name)
    if (!words) continue
    const level = levelFromName(s.name)
    if (level) idx.set(`${s.county}|${level}|${words}`, s)
    if (!idx.has(`${s.county}|any|${words}`)) idx.set(`${s.county}|any|${words}`, s)
  }
  return idx
}

const isPublic = (s: LiveBySchool) => !s.type || s.type === 'public'
const liveByIndex = buildLiveByIndex((livebySchools as LiveBySchool[]).filter(isPublic))
const nonPublicIndex = buildLiveByIndex((livebySchools as LiveBySchool[]).filter((s) => !isPublic(s)))

function lookup(idx: Map<string, LiveBySchool>, group: Pick<SchoolGroup, 'key' | 'county' | 'level'>): LiveBySchool | null {
  const words = group.key.split('|')[2] ?? ''
  return idx.get(group.key) ?? idx.get(`${group.county}|any|${words}`) ?? null
}

/** The public LiveBy school a group is, by county, level and name words. */
export function liveByMatch(group: Pick<SchoolGroup, 'key' | 'county' | 'level'>): LiveBySchool | null {
  return lookup(liveByIndex, group)
}

/**
 * School pages are for public schools only (Andy 2026-12-19: "only give it the
 * option for public schools, no charters"). A group is a charter or private
 * school when LiveBy says so and no public school has that name, or when an
 * MLS spelling says "charter".
 */
export function isNonPublicSchool(group: Pick<SchoolGroup, 'key' | 'county' | 'level' | 'spellings'>): boolean {
  if (liveByMatch(group)) return false
  if (lookup(nonPublicIndex, group)) return true
  return [...group.spellings.keys()].some((n) => /\bcharter\b/i.test(n))
}

export function qualifies(active: number, sold: number, known: boolean): boolean {
  return active + sold >= (known ? MIN_HOMES_KNOWN : MIN_HOMES_MLS_ONLY)
}

function monthsBefore(now: Date, months: number): string {
  const d = new Date(now)
  d.setUTCMonth(d.getUTCMonth() - months)
  return d.toISOString().slice(0, 10)
}

type SearchParams = Parameters<typeof repliersListings.search>[0]

async function aggregate(params: Record<string, unknown>, fields: string): Promise<Record<string, Record<string, Record<string, number>>>> {
  const res = (await repliersListings.search(
    { ...params, listings: false, resultsPerPage: 1, aggregates: fields } as unknown as SearchParams,
    false,
  )) as unknown as { aggregates?: Record<string, Record<string, Record<string, number>>> }
  return res.aggregates ?? {}
}

/** Homes per MLS school spelling in one city (for sale, or sold since `since`). */
async function cityCounts(cityName: string, since: string | null): Promise<LevelCounts> {
  const base: Record<string, unknown> = {
    city: [mlsPlaceName(cityName)],
    type: [RplType.Sale],
    boardId: config.settings.defaults.boardId,
    ...(since
      ? { status: [RplStatus.U], lastStatus: [RplLastStatus.Sld], minSoldDate: since }
      : { standardStatus: [RplStandardStatus.Active, RplStandardStatus.ComingSoon] }),
  }
  const fields = SCHOOL_LEVELS.map((l) => `raw.${SCHOOL_FIELDS[l]}`).join(',')
  const read = (agg: Record<string, Record<string, Record<string, number>>>, into: LevelCounts) => {
    for (const level of SCHOOL_LEVELS) {
      for (const [name, n] of Object.entries(agg['raw']?.[SCHOOL_FIELDS[level]] ?? {})) {
        const k = name.trim()
        if (k) into[level][k] = (into[level][k] ?? 0) + (Number(n) || 0)
      }
    }
  }
  const all = await aggregate(base, fields)
  const out = emptyCounts()
  const cut = SCHOOL_LEVELS.some((l) => Object.keys(all['raw']?.[SCHOOL_FIELDS[l]] ?? {}).length >= BUCKET_CAP)
  if (!cut) {
    read(all, out)
    return out
  }
  const zips = Object.keys((await aggregate(base, 'address.zip'))['address']?.['zip'] ?? {})
  for (const zip of zips) read(await aggregate({ ...base, zip: [zip] }, fields), out)
  return out
}

/** Every active city's MLS school counts, for sale and sold in the last 24 months. */
async function collectCounts(cities: readonly CityEntry[], now: Date): Promise<{ rows: SchoolCount[]; failed: string[] }> {
  const since = monthsBefore(now, SOLD_MONTHS)
  const rows: SchoolCount[] = []
  const failed: string[] = []
  for (const city of cities) {
    try {
      const [active, sold] = await Promise.all([cityCounts(city.name, null), cityCounts(city.name, since)])
      for (const level of SCHOOL_LEVELS) {
        const names = new Set([...Object.keys(active[level]), ...Object.keys(sold[level])])
        for (const name of names) {
          rows.push({ cityName: city.name, county: city.county, level, name, active: active[level][name] ?? 0, sold: sold[level][name] ?? 0 })
        }
      }
    } catch (err) {
      failed.push(`${city.name}: ${err instanceof Error ? err.message : String(err)}`)
    }
  }
  return { rows, failed }
}

const liveByUrls = new Set((livebySchools as LiveBySchool[]).map((s) => `${s.citySlug}/${s.slug}`))

/** A /{city}/schools/{slug} address no LiveBy school and no other zone page uses. */
async function freeSlug(citySlug: string, wanted: string): Promise<string> {
  let slug = wanted || 'school'
  for (let i = 2; liveByUrls.has(`${citySlug}/${slug}`) || (await SchoolZonePageModel.exists({ citySlug, slug })); i++) slug = `${wanted}-${i}`
  return slug
}

function citiesOf(g: SchoolGroup): ISchoolZonePage['cities'] {
  return [...g.cities].map(([name, c]) => ({ name, ...c })).sort((a, b) => b.active + b.sold - (a.active + a.sold))
}

let running: Promise<unknown> | null = null

/**
 * Bring the school zone pages up to date. New schools get a page, new
 * spellings join their school, and every page's counts are refreshed
 * (a school with no homes this run drops to 0 and loses its page).
 */
export function syncSchoolZonePages(cities: readonly CityEntry[] = activeCities, now = new Date()): Promise<unknown> {
  running ??= (async () => {
    const { rows, failed } = await collectCounts(cities, now)
    // A failed run keeps yesterday's pages rather than zero them out.
    if (!rows.length) return { error: 'no MLS school counts', failed }
    const groups = groupSchoolCounts(rows)
    const pages = await SchoolZonePageModel.find().lean<ISchoolZonePage[]>()
    const byKey = new Map<string, ISchoolZonePage>()
    for (const p of pages) for (const k of p.keys) byKey.set(k, p)
    const byLiveBy = new Map(pages.filter((p) => p.liveBySlug).map((p) => [`${p.citySlug}/${p.liveBySlug}`, p]))
    const touched = new Map<string, { page: ISchoolZonePage; groups: SchoolGroup[] }>()
    let created = 0

    for (const g of groups) {
      // No pages for charter or private schools; an existing one drops to 0 homes below and loses its page.
      if (isNonPublicSchool(g)) continue
      const alsoKeys = g.alsoKeys
      let page = byKey.get(g.key) ?? alsoKeys.map((k) => byKey.get(k)).find(Boolean) ?? null
      const lb = liveByMatch(g)
      if (!page && lb) page = byLiveBy.get(`${lb.citySlug}/${lb.slug}`) ?? null
      if (!page) {
        // Only make a page once the school has enough homes; smaller ones wait.
        if (!qualifies(g.active, g.sold, Boolean(lb))) continue
        const top = citiesOf(g)[0]!.name
        const name = lb?.name ?? schoolDisplayName([...g.spellings].map(([n, count]) => ({ name: n, count })), g.level)
        const citySlug = lb?.citySlug ?? slugify(top)
        const doc = await SchoolZonePageModel.create({
          keys: [g.key, ...alsoKeys.filter((k) => !byKey.has(k))],
          county: g.county,
          level: g.level,
          name,
          citySlug,
          cityName: lb ? (cities.find((c) => slugify(c.name) === lb.citySlug)?.name ?? top) : top,
          slug: lb?.slug ?? (await freeSlug(citySlug, schoolSlug(name))),
          liveBySlug: lb?.slug ?? null,
        })
        page = doc.toObject() as ISchoolZonePage
        if (lb) byLiveBy.set(`${lb.citySlug}/${lb.slug}`, page)
        created++
      }
      // A key another page already holds stays with that page (keys are unique).
      for (const k of [g.key, ...alsoKeys]) if (!byKey.has(k)) byKey.set(k, page)
      const t = touched.get(String(page._id)) ?? { page, groups: [] }
      t.groups.push(g)
      touched.set(String(page._id), t)
    }

    let updated = 0
    for (const page of await SchoolZonePageModel.find().lean<ISchoolZonePage[]>()) {
      const gs = touched.get(String(page._id))?.groups ?? []
      const cityMap = new Map<string, { active: number; sold: number }>()
      for (const g of gs) for (const [n, c] of g.cities) {
        const t = cityMap.get(n) ?? { active: 0, sold: 0 }
        cityMap.set(n, { active: t.active + c.active, sold: t.sold + c.sold })
      }
      const active = gs.reduce((s, g) => s + g.active, 0)
      const sold = gs.reduce((s, g) => s + g.sold, 0)
      const spellings = gs.flatMap((g) => [...g.spellings.keys()])
      const keys = gs.flatMap((g) => [g.key, ...g.alsoKeys]).filter((k) => String(byKey.get(k)?._id) === String(page._id))
      await SchoolZonePageModel.updateOne(
        { _id: page._id },
        {
          $addToSet: { mlsNames: { $each: spellings }, keys: { $each: keys } },
          $set: {
            activeCount: active,
            soldCount24m: sold,
            // Keep the last known cities when a school has nothing this run.
            ...(cityMap.size
              ? { cities: [...cityMap].map(([name, c]) => ({ name, ...c })).sort((a, b) => b.active + b.sold - (a.active + a.sold)) }
              : {}),
            hasPage: qualifies(active, sold, Boolean(page.liveBySlug)),
            statsUpdatedAt: now,
          },
        },
      )
      updated++
    }
    return { schools: groups.length, created, updated, failed }
  })().finally(() => {
    running = null
  })
  return running
}

// ── Reading and admin edits ─────────────────────────────────────────────────

function publicShape(p: ISchoolZonePage) {
  return {
    id: String(p._id),
    name: p.name,
    level: p.level,
    county: p.county,
    citySlug: p.citySlug,
    cityName: p.cityName,
    slug: p.slug,
    liveBySlug: p.liveBySlug ?? null,
    field: SCHOOL_FIELDS[p.level],
    mlsNames: p.mlsNames,
    cities: p.cities.map((c) => c.name),
    activeCount: p.activeCount,
    soldCount24m: p.soldCount24m,
    hasPage: p.hasPage,
  }
}

/** The page at /{city}/schools/{slug}, or where a merged-away address now points. */
export async function getSchoolZonePage(citySlug: string, slug: string) {
  const p = await SchoolZonePageModel.findOne({ citySlug, slug }).lean<ISchoolZonePage>()
  if (p) return { page: publicShape(p) }
  const moved = await SchoolZonePageModel.findOne({ formerSlugs: { $elemMatch: { citySlug, slug } } }).lean<ISchoolZonePage>()
  return moved ? { redirect: `/${moved.citySlug}/schools/${moved.slug}` } : null
}

/** Pages with enough homes (all cities, or one city's), for the schools hub and the sitemap. */
export async function listSchoolZonePages(citySlug?: string) {
  const pages = await SchoolZonePageModel.find({ hasPage: true, ...(citySlug ? { citySlug } : {}) })
    .sort({ level: 1, name: 1 })
    .lean<ISchoolZonePage[]>()
  return pages.map((p) => ({
    name: p.name,
    level: p.level,
    citySlug: p.citySlug,
    slug: p.slug,
    liveBySlug: p.liveBySlug ?? null,
    activeCount: p.activeCount,
    soldCount24m: p.soldCount24m,
    /** MLS cities with homes in the zone (website city sidebar: zones with homes for sale in that city). */
    cities: (p.cities ?? []).map((c) => ({ name: c.name, active: c.active })),
    /** MLS field and spellings (website listing page: links a home to its school zone pages). */
    field: SCHOOL_FIELDS[p.level],
    mlsNames: p.mlsNames,
    updatedAt: (p.statsUpdatedAt ?? p.updatedAt)?.toISOString?.() ?? null,
  }))
}

export async function listSchoolZonePagesForAdmin() {
  const pages = await SchoolZonePageModel.find().sort({ citySlug: 1, name: 1 }).lean<ISchoolZonePage[]>()
  return pages.map((p) => ({ ...publicShape(p), nameLocked: p.nameLocked, cities: p.cities, statsUpdatedAt: p.statsUpdatedAt ?? null }))
}

export async function renameSchoolZonePage(id: string, name: string) {
  const p = await SchoolZonePageModel.findByIdAndUpdate(id, { $set: { name, nameLocked: true } }, { new: true }).lean<ISchoolZonePage>()
  return p ? publicShape(p) : null
}

/**
 * Two pages that are one school: the target takes the others' spellings,
 * keys and counts (so later syncs keep them together); the others go away
 * and their addresses redirect to the target on the website.
 */
export async function mergeSchoolZonePages(targetId: string, sourceIds: string[]) {
  const target = await SchoolZonePageModel.findById(targetId).lean<ISchoolZonePage>()
  const sources = await SchoolZonePageModel.find({ _id: { $in: sourceIds.filter((s) => s !== targetId) } }).lean<ISchoolZonePage[]>()
  if (!target || !sources.length) return null
  const cityMap = new Map(target.cities.map((c) => [c.name, { active: c.active, sold: c.sold }]))
  for (const s of sources) for (const c of s.cities) {
    const t = cityMap.get(c.name) ?? { active: 0, sold: 0 }
    cityMap.set(c.name, { active: t.active + c.active, sold: t.sold + c.sold })
  }
  const active = target.activeCount + sources.reduce((n, s) => n + s.activeCount, 0)
  const sold = target.soldCount24m + sources.reduce((n, s) => n + s.soldCount24m, 0)
  // Keys are unique per page: free them from the sources first.
  await SchoolZonePageModel.deleteMany({ _id: { $in: sources.map((s) => s._id) } })
  const merged = await SchoolZonePageModel.findByIdAndUpdate(
    targetId,
    {
      $addToSet: {
        keys: { $each: sources.flatMap((s) => s.keys) },
        mlsNames: { $each: sources.flatMap((s) => s.mlsNames) },
        // A merged-away page that is not a LiveBy school page redirects here.
        formerSlugs: { $each: sources.filter((s) => !s.liveBySlug).flatMap((s) => [{ citySlug: s.citySlug, slug: s.slug }, ...(s.formerSlugs ?? [])]) },
      },
      $set: {
        cities: [...cityMap].map(([name, c]) => ({ name, ...c })).sort((a, b) => b.active + b.sold - (a.active + a.sold)),
        activeCount: active,
        soldCount24m: sold,
        hasPage: qualifies(active, sold, Boolean(target.liveBySlug)),
      },
    },
    { new: true },
  ).lean<ISchoolZonePage>()
  return { page: merged ? publicShape(merged) : null, removed: sources.map((s) => ({ citySlug: s.citySlug, slug: s.slug })) }
}
