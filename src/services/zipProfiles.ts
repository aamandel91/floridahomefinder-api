/**
 * South Florida ZIP code hub data: one ZipProfile per ZIP.
 *
 * Market sync (nightly, 3 Repliers calls per ZIP, homes for sale only):
 *   1. count, median list price, $/sq ft, days on market; year built and
 *      city counts (aggregates)
 *   2. homes with a monthly HOA fee: count + fee distribution
 *   3. single family homes with no HOA: count
 *
 * Hazard sync (weekly): up to HAZARD_SAMPLE_MAX homes for sale per ZIP are
 * checked against FEMA's high risk flood zones (NFHL layer 28, SFHA_TF = 'T')
 * and the Community Development Districts on SFWMD's special district map.
 * The shares are "of the homes for sale we checked", not of land area.
 */
import config from '../config.js'
import { slugify } from '../config/activeMarkets.js'
import { ALL_ZIPS, ZIP_COUNTY } from '../config/southFloridaZips.js'
import { MlsCityModel } from '../models/City.js'
import { ZipProfileModel, type IZipProfile } from '../models/ZipProfile.js'
import { RplStandardStatus, RplType } from '../types/repliers.js'
import { MARKET_STATS_PROPERTY_TYPES } from './stats.js'
import { repliersListings } from './instances.js'
import {
  medianOfCounts,
  polysContaining,
  round3,
  shareAtLeast,
  TILE_DEG,
  tileKey,
  toPoly,
  type Poly,
} from '../lib/zipProfileMath.js'


/** Florida Building Code took effect March 2002; newer homes usually insure for less. */
export const NEW_CODE_YEAR = 2002
export const HAZARD_SAMPLE_MAX = 300
/** Pause between Repliers calls (account limit is 5/s; leave room for site traffic). */
const CALL_GAP_MS = 400

const FEMA_SFHA_URL =
  'https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer/28/query'
const SFWMD_DISTRICTS_URL =
  'https://geoweb.sfwmd.gov/agsext1/rest/services/WaterManagementSystem/SFWMD_Special_Districts/FeatureServer/3/query'

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function tileEnvelope(key: string): string {
  const [x, y] = key.split(':').map(Number) as [number, number]
  const r = (n: number) => Number(n.toFixed(4))
  return `${r(x * TILE_DEG)},${r(y * TILE_DEG)},${r((x + 1) * TILE_DEG)},${r((y + 1) * TILE_DEG)}`
}

// ── Repliers ────────────────────────────────────────────────────────────────

type Aggs = Record<string, unknown>

async function zipSearch(zip: string, extra: Record<string, unknown>) {
  return (await repliersListings.search(
    {
      zip: [zip],
      type: [RplType.Sale],
      standardStatus: [RplStandardStatus.Active, RplStandardStatus.ComingSoon],
      boardId: config.settings.defaults.boardId,
      propertyType: MARKET_STATS_PROPERTY_TYPES,
      listings: false,
      resultsPerPage: 1,
      ...extra,
    } as unknown as Parameters<typeof repliersListings.search>[0],
    false,
  )) as unknown as {
    count?: number
    listings?: Array<{ map?: { latitude?: number | string; longitude?: number | string } }>
    statistics?: {
      listPrice?: { med?: number }
      sqft?: { medPriceLow?: number }
      daysOnMarket?: { med?: number }
    }
    aggregates?: Aggs
  }
}

function agg(aggs: Aggs | undefined, path: string): Record<string, number> {
  if (!aggs) return {}
  const flat = aggs[path]
  if (flat && typeof flat === 'object') return flat as Record<string, number>
  let node: unknown = aggs
  for (const part of path.split('.')) node = (node as Record<string, unknown> | undefined)?.[part]
  return (node && typeof node === 'object' ? node : {}) as Record<string, number>
}

/** ZIP → configured city with the most of its listings (from city-page-data-sync). */
async function zipCityMap(): Promise<Map<string, { slug: string; name: string; n: number }>> {
  const cities = await MlsCityModel.find({}).select('slug name zipCounts').lean()
  const best = new Map<string, { slug: string; name: string; n: number }>()
  for (const c of cities) {
    for (const [zip, n] of Object.entries((c.zipCounts ?? {}) as Record<string, number>)) {
      const cur = best.get(zip)
      if (!cur || n > cur.n) best.set(zip, { slug: c.slug, name: c.name, n })
    }
  }
  return best
}

export async function syncZipMarket(
  zip: string,
  cityByZip: Map<string, { slug: string; name: string }>,
): Promise<Partial<IZipProfile>> {
  const main = await zipSearch(zip, {
    statistics: 'med-listPrice,med-priceSqft,med-daysOnMarket',
    aggregates: 'details.yearBuilt,address.city',
  })
  await sleep(CALL_GAP_MS)
  const hoa = await zipSearch(zip, {
    'raw.AssociationFeeFrequency': 'Monthly',
    minMaintenanceFee: 1,
    aggregates: 'condominium.fees.maintenance',
  })
  await sleep(CALL_GAP_MS)
  const noHoa = await zipSearch(zip, { style: ['Single Family Residence'], maxMaintenanceFee: 0 })

  const thisYear = new Date().getFullYear() + 1
  const years = agg(main.aggregates, 'details.yearBuilt')
  const mlsCities = Object.entries(agg(main.aggregates, 'address.city')).sort((a, b) => b[1] - a[1])
  const city = cityByZip.get(zip)
  const med = (n?: number) => (n && n > 0 ? Math.round(n) : null)
  return {
    county: ZIP_COUNTY[zip] ?? '',
    citySlug: city?.slug ?? (mlsCities[0] ? slugify(mlsCities[0][0]) : undefined),
    cityName: city?.name ?? mlsCities[0]?.[0],
    activeCount: main.count ?? 0,
    medianListPrice: med(main.statistics?.listPrice?.med),
    medianPricePerSqft: med(main.statistics?.sqft?.medPriceLow),
    medianDaysOnMarket: main.statistics?.daysOnMarket?.med ?? null,
    medianYearBuilt: medianOfCounts(years, 1850, thisYear),
    builtAfter2002Share: shareAtLeast(years, NEW_CODE_YEAR, 1850, thisYear),
    // A monthly fee over $5,000 is a typo or a whole-building fee.
    medianMonthlyHoa: medianOfCounts(agg(hoa.aggregates, 'condominium.fees.maintenance'), 1, 5000),
    monthlyHoaCount: hoa.count ?? 0,
    singleFamilyNoHoaCount: noHoa.count ?? 0,
    marketUpdatedAt: new Date(),
  }
}

// ── FEMA + SFWMD ────────────────────────────────────────────────────────────

async function arcgisQuery(url: string, params: Record<string, string>): Promise<Array<{ attributes?: Record<string, unknown>; geometry?: { rings?: number[][][] } }>> {
  const out: Array<{ attributes?: Record<string, unknown>; geometry?: { rings?: number[][][] } }> = []
  for (let offset = 0; offset < 20_000; offset += 1000) {
    const qs = new URLSearchParams({
      ...params,
      inSR: '4326',
      outSR: '4326',
      returnGeometry: 'true',
      resultOffset: String(offset),
      resultRecordCount: '1000',
      f: 'json',
    })
    const res = await fetch(`${url}?${qs}`, { signal: AbortSignal.timeout(60_000) })
    if (!res.ok) throw new Error(`${new URL(url).host} HTTP ${res.status}`)
    const json = (await res.json()) as {
      error?: unknown
      features?: typeof out
      exceededTransferLimit?: boolean
    }
    if (json.error) throw new Error(`${new URL(url).host} error ${JSON.stringify(json.error)}`)
    out.push(...(json.features ?? []))
    if (!json.exceededTransferLimit) break
  }
  return out
}

const femaTiles = new Map<string, Poly[]>()

async function femaTile(key: string): Promise<Poly[]> {
  const hit = femaTiles.get(key)
  if (hit) return hit
  const features = await arcgisQuery(FEMA_SFHA_URL, {
    geometry: tileEnvelope(key),
    geometryType: 'esriGeometryEnvelope',
    spatialRel: 'esriSpatialRelIntersects',
    where: "SFHA_TF = 'T'",
    outFields: 'FLD_ZONE',
    maxAllowableOffset: '0.00005',
    geometryPrecision: '5',
  })
  const polys = features.filter((f) => f.geometry?.rings?.length).map((f) => toPoly(f.geometry!.rings!))
  femaTiles.set(key, polys)
  return polys
}

async function cddPolys(): Promise<Poly[]> {
  const features = await arcgisQuery(SFWMD_DISTRICTS_URL, {
    where: "UPPER(SPECIAL_DISTRICT_NAME) LIKE '%COMMUNITY DEVELOPMENT%'",
    outFields: 'SPECIAL_DISTRICT_NAME',
    maxAllowableOffset: '0.0001',
    geometryPrecision: '5',
  })
  return features
    .filter((f) => f.geometry?.rings?.length)
    .map((f) => toPoly(f.geometry!.rings!, String(f.attributes?.['SPECIAL_DISTRICT_NAME'] ?? '').trim()))
}

async function zipPoints(zip: string): Promise<Array<[number, number]>> {
  const points: Array<[number, number]> = []
  for (let pageNum = 1; points.length < HAZARD_SAMPLE_MAX && pageNum <= 3; pageNum++) {
    const page = await zipSearch(zip, { listings: true, resultsPerPage: 100, pageNum, fields: 'map' })
    const rows = page.listings ?? []
    for (const l of rows) {
      const lat = Number(l.map?.latitude)
      const lng = Number(l.map?.longitude)
      // Inside South Florida only; bad pins land in the ocean or at 0,0.
      if (lat > 24.5 && lat < 28 && lng > -81.5 && lng < -79.8) points.push([lng, lat])
    }
    if (rows.length < 100) break
    await sleep(CALL_GAP_MS)
  }
  return points.slice(0, HAZARD_SAMPLE_MAX)
}

export async function syncZipHazards(zip: string, cdds: Poly[]): Promise<Partial<IZipProfile>> {
  const points = await zipPoints(zip)
  if (points.length === 0) {
    return { hazardSample: 0, floodShare: null, cddShare: null, cddNames: [], hazardsUpdatedAt: new Date() }
  }
  let flood = 0
  let inCdd = 0
  const names = new Map<string, number>()
  for (const [lng, lat] of points) {
    if (polysContaining(lng, lat, await femaTile(tileKey(lng, lat))).length) flood++
    const hits = polysContaining(lng, lat, cdds)
    if (hits.length) inCdd++
    for (const h of hits) if (h.name) names.set(h.name, (names.get(h.name) ?? 0) + 1)
  }
  return {
    hazardSample: points.length,
    floodShare: round3(flood / points.length),
    cddShare: round3(inCdd / points.length),
    cddNames: [...names.entries()].sort((a, b) => b[1] - a[1]).map(([n]) => n).slice(0, 8),
    hazardsUpdatedAt: new Date(),
  }
}

// ── Runs ────────────────────────────────────────────────────────────────────

let running: Promise<unknown> | null = null

/** All ZIPs, one at a time. `hazards` also refreshes flood + CDD shares. One run at a time. */
export function syncZipProfiles(opts: { hazards?: boolean } = {}): Promise<unknown> {
  running ??= (async () => {
    const started = Date.now()
    const cityByZip = await zipCityMap()
    let cdds: Poly[] | null = null
    const errors: string[] = []
    if (opts.hazards) {
      femaTiles.clear()
      try {
        cdds = await cddPolys()
      } catch (err) {
        errors.push(`cdd: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    let market = 0
    let hazards = 0
    for (const zip of ALL_ZIPS) {
      try {
        const set = await syncZipMarket(zip, cityByZip)
        await ZipProfileModel.updateOne({ _id: zip }, { $set: set }, { upsert: true })
        market++
      } catch (err) {
        errors.push(`${zip} market: ${err instanceof Error ? err.message : String(err)}`)
      }
      if (opts.hazards) {
        try {
          const set = await syncZipHazards(zip, cdds ?? [])
          // Without the CDD map, keep last week's CDD share.
          if (!cdds) {
            delete set.cddShare
            delete set.cddNames
          }
          await ZipProfileModel.updateOne({ _id: zip }, { $set: { county: ZIP_COUNTY[zip], ...set } }, { upsert: true })
          hazards++
        } catch (err) {
          errors.push(`${zip} hazards: ${err instanceof Error ? err.message : String(err)}`)
        }
      }
      await sleep(CALL_GAP_MS)
    }
    femaTiles.clear()
    if (errors.length) console.error('[zip-profiles] errors:', errors.slice(0, 50))
    return { zips: ALL_ZIPS.length, market, hazards, errors: errors.length, durationMs: Date.now() - started }
  })().finally(() => {
    running = null
  })
  return running
}

/** True until every ZIP has had a flood + CDD check. */
export async function zipHazardsMissing(): Promise<boolean> {
  const done = await ZipProfileModel.countDocuments({ hazardsUpdatedAt: { $exists: true } })
  return done < ALL_ZIPS.length
}

export type PublicZipProfile = Omit<IZipProfile, '_id' | 'createdAt' | 'updatedAt'> & { zip: string }

export async function listZipProfiles(): Promise<PublicZipProfile[]> {
  const rows = await ZipProfileModel.find({}).sort({ _id: 1 }).lean<IZipProfile[]>()
  return rows.map(({ _id, createdAt: _c, updatedAt: _u, ...rest }) => ({ zip: _id, ...rest }))
}
