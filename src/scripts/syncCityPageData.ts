/**
 * Pre-run script: populate City documents with full page data from Repliers.
 *
 * For each active city this script fetches and stores:
 *   - Total active listing count
 *   - Zip codes with active listings  (via aggregates=address.zip)
 *   - Neighborhoods                   (via /locations?type=neighborhood, per county)
 *   - Per-subtype listing counts      (for all Browse-by-Type subtypes)
 *
 * Run ONCE after initial deploy, then let the cron job (city-page-data-sync)
 * keep data fresh on a daily schedule.
 *
 * Usage:
 *   cd backend && npm run sync:city-page-data
 *
 * Optional env:
 *   CITY_FILTER=Miami,Fort Pierce   — only process these cities (comma-separated)
 */
import 'dotenv/config'
import mongoose from 'mongoose'
import config from '../config.js'
import RepliersListings from '../services/repliers/listings.js'
import { MlsCityModel } from '../models/City.js'
import { activeCities, activeCounties, slugify } from '../config/activeMarkets.js'
import {
  buildSubTypeFilters,
  PHOTO_SCORE_MIN_COVERAGE,
  type SubTypeConfig,
  usesPhotoScores,
} from '../config/subTypes.js'
import { getNiches } from '../services/niches.js'
import { RplStandardStatus, RplStatus, RplType } from '../types/repliers.js'
import { repliersHeaders } from '../lib/repliersContext.js'

/** Exact city names, comma-separated. "Port St. Lucie,Fort Pierce" syncs those two. */
const CITY_FILTERS = (process.env['CITY_FILTER'] ?? '')
  .split(',')
  .map((name) => name.trim().toLowerCase())
  .filter(Boolean)

// ── Neighborhood helpers ─────────────────────────────────────────────────────

interface RepliersLocationEntry {
  name: string
  type: string
  address?: { city?: string; area?: string }
}

interface RepliersLocationsPage {
  page: number
  numPages: number
  locations: RepliersLocationEntry[]
}

/**
 * Fetch all neighborhoods for one county from the Repliers /locations API.
 * Returns a Map of lowercased-city-name → neighborhood names[].
 * One call per county (paginated), cached so we don't repeat per city.
 */
async function fetchCountyNeighborhoods(
  county: string,
): Promise<Map<string, string[]>> {
  const headers = {
    ...repliersHeaders(),
    'Content-Type': 'application/json',
  }
  const collected: RepliersLocationEntry[] = []
  let page = 1
  let numPages = 1

  while (page <= numPages && page <= 50) {
    const url =
      `${config.repliers.base_url}/locations?` +
      `area=${encodeURIComponent(county)}&type=neighborhood` +
      `&dropCoordinates=true&pageSize=100&page=${page}`
    const res = await fetch(url, { headers })
    if (!res.ok) {
      throw new Error(
        `Repliers /locations error for ${county}: ${res.status} ${res.statusText}`,
      )
    }
    const json = (await res.json()) as RepliersLocationsPage
    if (Array.isArray(json.locations)) collected.push(...json.locations)
    numPages = json.numPages ?? 1
    page++
  }

  const map = new Map<string, string[]>()
  for (const loc of collected) {
    const city = (loc.address?.city ?? '').trim().toLowerCase()
    const name = (loc.name ?? '').trim()
    if (!city || !name) continue
    if (!map.has(city)) map.set(city, [])
    map.get(city)!.push(name)
  }
  return map
}

// ── Per-city sync ────────────────────────────────────────────────────────────

async function syncCity(
  entry: (typeof activeCities)[0],
  repliersClient: RepliersListings,
  boardIds: number[],
  /** Pre-fetched neighborhood map: lowercased city name → neighborhood names */
  neighborhoodsByCity: Map<string, string[]>,
  /** Enabled niches (built-in + admin-saved) to count. */
  niches: SubTypeConfig[],
) {
  const slug = slugify(entry.name)

  // One live count site-wide: Active + Coming Soon only, sale type only.
  const activeCs = [RplStandardStatus.Active, RplStandardStatus.ComingSoon]

  // 1+2. Total count, zip codes and neighborhood counts in one aggregates call
  const zipResult = (await repliersClient.search(
    {
      city: [entry.name],
      type: [RplType.Sale],
      standardStatus: activeCs,
      boardId: boardIds,
      listings: false,
      resultsPerPage: 1,
      aggregates: 'address.zip,address.neighborhood',
    } as unknown as Parameters<typeof repliersClient.search>[0],
    false,
  )) as unknown as {
    count?: number
    aggregates?: {
      'address.zip'?: Record<string, number>
      address?: { zip?: Record<string, number>; neighborhood?: Record<string, number> }
    }
  }
  const totalCount = zipResult.count ?? 0

  const zipAgg = zipResult.aggregates ?? {}
  const zipData =
    (zipAgg as Record<string, unknown>)['address.zip'] ??
    zipAgg.address?.zip ??
    {}
  const zipCodes = Object.keys(zipData as Record<string, number>)
    .filter((z) => /^\d{5}$/.test(z))
    .sort()
  const zipCounts = Object.fromEntries(
    zipCodes.map((z) => [z, Number((zipData as Record<string, number>)[z]) || 0]),
  )

  // Active counts per neighborhood, matched by name (case-insensitive).
  const hoodCounts = new Map(
    Object.entries(zipAgg.address?.neighborhood ?? {}).map(
      ([name, count]) => [name.toLowerCase(), Number(count) || 0] as const,
    ),
  )

  // 3. Neighborhoods from pre-fetched /locations data (no extra API call)
  const hoodNames = neighborhoodsByCity.get(entry.name.toLowerCase()) ?? []
  const neighborhoods = hoodNames
    .map((name) => ({ name, activeCount: hoodCounts.get(name.toLowerCase()) ?? 0 }))
    .sort((a, b) => a.name.localeCompare(b.name))

  // 4. Per-subtype listing counts
  const subTypeCounts: Record<string, number> = {}
  const subTypeErrors: string[] = []

  // Niches filtered on Repliers photo scores only count where most of the
  // city's listings are scored (Beaches MLS has none), so they stay unlinked
  // and out of the sitemap elsewhere.
  let photoScoresCovered = true
  if (niches.some(usesPhotoScores) && totalCount > 0) {
    try {
      const scored = (await repliersClient.search(
        {
          city: [entry.name],
          type: [RplType.Sale],
          standardStatus: activeCs,
          boardId: boardIds,
          listings: false,
          resultsPerPage: 1,
          minQuality: 1,
        } as unknown as Parameters<typeof repliersClient.search>[0],
        false,
      )) as unknown as { count?: number }
      photoScoresCovered = (scored.count ?? 0) / totalCount >= PHOTO_SCORE_MIN_COVERAGE
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      subTypeErrors.push(`  photo score coverage: ${msg}`)
      photoScoresCovered = false
    }
  }

  for (const subType of niches) {
    if (!photoScoresCovered && usesPhotoScores(subType)) continue
    try {
      const filters = buildSubTypeFilters(subType)
      // buildSubTypeFilters supplies type (sale/lease) + style — spread last.
      // Never mix standardStatus with lastStatus (foreclosures).
      const statusScope = filters['lastStatus']
        ? { status: [RplStatus.A] }
        : { standardStatus: activeCs }
      const stResult = (await repliersClient.search(
        {
          city: [entry.name],
          ...statusScope,
          boardId: boardIds,
          listings: false,
          resultsPerPage: 1,
          ...filters,
        } as unknown as Parameters<typeof repliersClient.search>[0],
        false,
      )) as unknown as { count?: number }
      const stCount = stResult.count ?? 0
      if (stCount > 0) subTypeCounts[subType.slug] = stCount
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      subTypeErrors.push(`  ${subType.slug}: ${msg}`)
    }
  }

  // 5. Upsert City document
  const existing = await MlsCityModel.findOne({ slug })
  await MlsCityModel.findOneAndUpdate(
    { slug },
    {
      $set: {
        listingCount: totalCount,
        listingCountUpdatedAt: new Date(),
        zipCodes,
        zipCounts,
        neighborhoods,
        subTypeCounts,
        pageDataUpdatedAt: new Date(),
      },
      $setOnInsert: {
        name: entry.name,
        slug,
        county: entry.county,
        state: 'Florida',
        lat: entry.lat,
        lng: entry.lng,
        featured: false,
        orderIndex: 0,
        status: 'published',
      },
    },
    { upsert: true, returnDocument: 'after' },
  )

  return {
    seeded: !existing,
    totalCount,
    zipCodes: zipCodes.length,
    neighborhoods: neighborhoods.length,
    subTypeCounts,
    subTypeErrors,
  }
}

// ── Main ─────────────────────────────────────────────────────────────────────

async function main() {
  const boardIds = config.settings.defaults.boardId
  const citiesToProcess = CITY_FILTERS.length
    ? activeCities.filter((c) => CITY_FILTERS.includes(c.name.toLowerCase()))
    : activeCities

  console.log(`\n🏙  City page data sync`)
  console.log(`   MongoDB:  ${config.db.uri.replace(/\/\/.*@/, '//***@')}`)
  console.log(`   Boards:   ${boardIds.join(', ')}`)
  console.log(`   Cities:   ${citiesToProcess.length}`)
  if (CITY_FILTERS.length) console.log(`   Filter:   ${CITY_FILTERS.join(', ')}`)
  await mongoose.connect(config.db.uri)
  console.log('✅  MongoDB connected\n')
  const niches = (await getNiches()).filter((n) => n.enabled)
  console.log(`   Niches: ${niches.length}\n`)

  const repliersClient = new RepliersListings(config)

  // Pre-fetch neighborhoods per county (one call per county, not per city)
  console.log('📍  Pre-fetching neighborhoods from Repliers /locations...')
  const neighborhoodsByCity = new Map<string, string[]>()
  const countiesToFetch = CITY_FILTERS.length
    ? [...new Set(citiesToProcess.map((c) => c.county))]
    : activeCounties

  for (const county of countiesToFetch) {
    try {
      const countyMap = await fetchCountyNeighborhoods(county)
      for (const [city, hoods] of countyMap) {
        const existing = neighborhoodsByCity.get(city) ?? []
        neighborhoodsByCity.set(city, [...existing, ...hoods])
      }
      const totalHoods = Array.from(countyMap.values()).reduce(
        (s, h) => s + h.length,
        0,
      )
      console.log(`   ✓ ${county}: ${totalHoods} neighborhoods`)
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      console.warn(`   ⚠️  ${county}: ${msg}`)
    }
  }
  console.log()

  let processed = 0
  let seeded = 0
  const allErrors: string[] = []
  const startedAt = Date.now()

  for (const entry of citiesToProcess) {
    const label = `[${++processed}/${citiesToProcess.length}] ${entry.name}`
    process.stdout.write(`${label} ... `)

    try {
      const result = await syncCity(
        entry,
        repliersClient,
        boardIds,
        neighborhoodsByCity,
        niches,
      )
      const activeSubTypes = Object.keys(result.subTypeCounts).length
      console.log(
        `✅  count=${result.totalCount} zips=${result.zipCodes} hoods=${result.neighborhoods} subtypes=${activeSubTypes}${result.seeded ? ' (new)' : ''}`,
      )
      if (result.subTypeErrors.length) {
        for (const e of result.subTypeErrors) {
          console.warn(`   ⚠️  ${e}`)
          allErrors.push(`${entry.name}${e}`)
        }
      }
      if (result.seeded) seeded++
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err)
      console.error(`❌  ${msg}`)
      allErrors.push(`${entry.name}: ${msg}`)
    }
  }

  const elapsed = ((Date.now() - startedAt) / 1000).toFixed(1)
  console.log(`\n🏁  Done in ${elapsed}s`)
  console.log(`   Processed: ${processed}`)
  console.log(`   Seeded (new docs): ${seeded}`)
  if (allErrors.length) {
    console.warn(`   Errors (${allErrors.length}):`)
    for (const e of allErrors) console.warn(`   ⚠️  ${e}`)
  }

  await mongoose.disconnect()
  process.exit(allErrors.length > 0 ? 1 : 0)
}

main().catch((err) => {
  console.error('Fatal error:', err)
  process.exit(1)
})
