import type {
  RplListingsSearchDto,
} from '../validate/listings.js'
import type {
  RplListingsSearchResponse,
  RplListingsSingle,
} from './repliers/listings.js'
import type ListingsService from './listings.js'
import type SchoolsLookupService from './schoolsLookup.js'
import type { BestSchools, SchoolLevelFilter } from './schoolsLookup.js'
import {
  buildAllowedMap,
  buildSchoolMapPolygon,
  SOUTH_FL_MAP,
  splitRepliersMap,
} from '../lib/polygonSearch.js'

export type SearchToken = { search: string; searchFields: string }
export type RadiusCenter = { lat: string; long: string; radius: number }
export type PolygonZone = { type: 'exclude'; coords: [number, number][] }

export interface ExactSearchRequest {
  filters: Omit<RplListingsSearchDto, 'app_state'>
  amenitiesAnd?: string[]
  amenitiesOr?: string[]
  searchOr?: SearchToken[]
  searchOrGroups?: SearchToken[][]
  schoolRadiusCenters?: RadiusCenter[]
  schoolRating?: number
  /** Upper bound on the 1–10 school rating scale. 0 or omitted = no maximum. */
  schoolRatingMax?: number
  schoolLevel?: SchoolLevelFilter
  excludeZones?: PolygonZone[]
  page?: number
  pageSize?: number
  listings?: boolean
  sortBy?: string
  appState?: RplListingsSearchDto['app_state']
}

type Listing = RplListingsSingle & Record<string, unknown>
type BranchResult = {
  ids: Set<string>
  listings: Map<string, Listing>
}

const SCAN_PAGE_SIZE = 100 // Repliers returns at most 100 rows a page
const CACHE_TTL_MS = 60_000
const branchCache = new Map<
  string,
  { expiresAt: number; value: BranchResult }
>()
const inFlight = new Map<string, Promise<BranchResult>>()
const scanWaiters: Array<() => void> = []
let activeScans = 0
const MAX_CONCURRENT_SCANS = 3

export const resetExactSearchCache = () => {
  branchCache.clear()
  inFlight.clear()
}

const withScanPermit = async <T>(work: () => Promise<T>): Promise<T> => {
  if (activeScans >= MAX_CONCURRENT_SCANS) {
    await new Promise<void>((resolve) => scanWaiters.push(resolve))
  }
  activeScans += 1
  try {
    return await work()
  } finally {
    activeScans -= 1
    scanWaiters.shift()?.()
  }
}

const stable = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stable)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => [k, stable(v)]),
    )
  }
  return value
}

const cacheKey = (value: unknown) => JSON.stringify(stable(value))

const listingKey = (listing: Record<string, unknown>): string | null => {
  const mls = listing['mlsNumber']
  return typeof mls === 'string' && mls ? mls : null
}

const DESCRIPTION_FIELD = 'details.description'

const tokenClause = (token: SearchToken): Record<string, unknown> => {
  if (token.searchFields === DESCRIPTION_FIELD) {
    return { search: token.search, searchFields: token.searchFields }
  }
  // A leading "=" asks for the raw value itself. contains:Shutters also
  // matches AccordionShutters, so the standalone Shutters token cannot use it.
  if (token.searchFields.startsWith('=')) {
    return { [token.searchFields.slice(1)]: token.search }
  }
  return { [token.searchFields]: `contains:${token.search}` }
}

const isExclusionToken = (token: SearchToken) =>
  token.searchFields.startsWith('!')

const exclusionClause = (token: SearchToken): Record<string, unknown> => ({
  search: token.search,
  searchFields: token.searchFields.slice(1),
})

const isDescriptionExclusion = (token: SearchToken) =>
  isExclusionToken(token) &&
  token.searchFields.slice(1) === DESCRIPTION_FIELD

/** Deduplicated `-term` keyword exclusions targeting public remarks. */
export const descriptionExclusionTerms = (
  tokens: SearchToken[],
): string[] => [
  ...new Set(
    tokens.filter(isDescriptionExclusion).map((token) => token.search),
  ),
]

/**
 * Repliers natively excludes keywords inside the `search` value:
 * `search=dock,not:pool&searchFields=details.description` returns dock
 * listings without pool in one call — no scan-and-subtract pass.
 */
export const withDescriptionExclusions = (
  search: string,
  terms: string[],
): string =>
  [...(search ? [search] : []), ...terms.map((term) => `not:${term}`)].join(
    ',',
  )

const isContainsValue = (value: unknown): value is string =>
  typeof value === 'string' && /^contains:/i.test(value)

const asContainsList = (value: unknown): string[] | null => {
  if (isContainsValue(value)) return [value]
  if (
    Array.isArray(value) &&
    value.length > 0 &&
    value.every(isContainsValue)
  ) {
    return value as string[]
  }
  return null
}

const mergeOperatorValues = (
  existing: unknown,
  incoming: unknown,
): string | string[] | undefined => {
  const parts = (value: unknown): string[] => {
    if (Array.isArray(value)) return value.map(String).filter(Boolean)
    if (value == null || value === '') return []
    return [String(value)]
  }
  const merged = [...new Set([...parts(existing), ...parts(incoming)])]
  if (!merged.length) return undefined
  return merged.length === 1 ? merged[0] : merged
}

/**
 * Cartesian-product merge for bundled queries. Same-field contains: values from
 * different AND groups are accumulated (with operator=and:<field>) instead of
 * overwriting — otherwise only the last feature group survives.
 */
export const mergeQueryClause = (
  base: Record<string, unknown>,
  choice: Record<string, unknown>,
): Record<string, unknown> => {
  const result: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(choice)) {
    if (key === 'operator') {
      result.operator = mergeOperatorValues(result.operator, value)
      continue
    }
    if (!(key in result)) {
      result[key] = value
      continue
    }
    const existingContains = asContainsList(result[key])
    const incomingContains = asContainsList(value)
    if (existingContains && incomingContains) {
      const merged = [...new Set([...existingContains, ...incomingContains])]
      result[key] = merged.length === 1 ? merged[0] : merged
      if (merged.length > 1) {
        result.operator = mergeOperatorValues(result.operator, `and:${key}`)
      }
      continue
    }
    // Non-mergeable collision (search/searchFields). Last write wins;
    // requiresDescriptionAndAcrossGroups skips the bundled path for those.
    result[key] = value
  }
  return result
}

const multiplyQueries = (
  current: Array<Record<string, unknown>>,
  choices: Array<Record<string, unknown>>,
): Array<Record<string, unknown>> =>
  current.flatMap((base) =>
    choices.map((choice) => mergeQueryClause(base, choice)),
  )

/**
 * Public remarks use a single search/searchFields pair per Repliers query.
 * Several description groups must AND via fan-out intersection, not bundling.
 */
export const requiresDescriptionAndAcrossGroups = ({
  searchOr = [],
  searchOrGroups = [],
}: Pick<ExactSearchRequest, 'searchOr' | 'searchOrGroups'>): boolean => {
  let descriptionGroups = 0
  const tokenGroups = [
    ...(searchOr.length ? [searchOr] : []),
    ...searchOrGroups,
  ]
  for (const group of tokenGroups) {
    if (
      group.some(
        (token) =>
          !isExclusionToken(token) && token.searchFields === DESCRIPTION_FIELD,
      )
    ) {
      descriptionGroups += 1
    }
  }
  return descriptionGroups > 1
}

export const withoutBundledConflicts = <T extends object>(
  params: T,
  queries: Array<Record<string, unknown>>,
): T => {
  const result = { ...params } as T & Record<string, unknown>
  // Synthetic token branches replace the legacy single-search channel. Clear
  // both fields even when the branch is represented as raw.Field=contains:…
  // rather than search/searchFields.
  if (queries.length) {
    delete result['search']
    delete result['searchFields']
  }
  for (const query of queries) {
    for (const key of Object.keys(query)) delete result[key]
  }
  return result
}

export const buildBundledQueries = ({
  amenitiesAnd,
  amenitiesOr,
  searchOr,
  searchOrGroups,
  schoolRadiusCenters,
}: Pick<
  ExactSearchRequest,
  | 'amenitiesAnd'
  | 'amenitiesOr'
  | 'searchOr'
  | 'searchOrGroups'
  | 'schoolRadiusCenters'
>): {
  globalAmenities?: string[]
  queries: Array<Record<string, unknown>>
} => {
  let queries: Array<Record<string, unknown>> = [{}]
  const requiredAmenities = amenitiesAnd ?? []
  if (amenitiesOr?.length) {
    queries = multiplyQueries(
      queries,
      amenitiesOr.map((token) => ({
        amenities: [...requiredAmenities, token],
      })),
    )
  }
  if (schoolRadiusCenters?.length) {
    queries = multiplyQueries(
      queries,
      schoolRadiusCenters.map((center) => ({
        lat: center.lat,
        long: center.long,
        radius: center.radius,
      })),
    )
  }
  const tokenGroups = [
    ...(searchOr?.length ? [searchOr] : []),
    ...(searchOrGroups ?? []),
  ]
  for (const group of tokenGroups) {
    const positiveGroup = group.filter((token) => !isExclusionToken(token))
    if (!positiveGroup.length) continue
    queries = multiplyQueries(
      queries,
      // Structured raw MLS fields are comma-delimited scalar strings. The
      // search/searchFields API only matches a whole field value, so even a
      // single token must use contains: to include combined values such as
      // "CanalFront,NoFixedBridges,OceanAccess".
      positiveGroup.map(tokenClause),
    )
  }
  // Keyword exclusions ride the same Repliers query as `not:` terms instead
  // of a separate scanned branch subtracted afterwards. Attach them to the
  // description search when present; otherwise they are the search.
  const excludeTerms = descriptionExclusionTerms(tokenGroups.flat())
  if (excludeTerms.length) {
    queries = queries.map((query) =>
      query.searchFields === DESCRIPTION_FIELD &&
      typeof query.search === 'string'
        ? {
            ...query,
            search: withDescriptionExclusions(query.search, excludeTerms),
          }
        : 'search' in query
          ? query
          : {
              ...query,
              search: withDescriptionExclusions('', excludeTerms),
              searchFields: DESCRIPTION_FIELD,
            },
    )
  }
  return {
    globalAmenities:
      requiredAmenities.length && !amenitiesOr?.length
        ? requiredAmenities
        : undefined,
    queries,
  }
}

export const unionSets = (sets: Set<string>[]): Set<string> => {
  const result = new Set<string>()
  for (const set of sets) for (const id of set) result.add(id)
  return result
}

export const intersectSets = (sets: Set<string>[]): Set<string> => {
  if (!sets.length) return new Set()
  const [smallest, ...rest] = [...sets].sort((a, b) => a.size - b.size)
  return new Set([...smallest].filter((id) => rest.every((set) => set.has(id))))
}

const toNumber = (value: unknown): number | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string') {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

const coordsFor = (listing: Listing): { lat: number; lng: number } | null => {
  const map = listing['map'] as Record<string, unknown> | undefined
  if (!map) return null
  const lat = toNumber(map['latitude'])
  const lng = toNumber(map['longitude'])
  return lat === null || lng === null ? null : { lat, lng }
}

const getPath = (listing: Listing, paths: string[]): number | string | null => {
  for (const path of paths) {
    let value: unknown = listing
    for (const part of path.split('.')) {
      value =
        value && typeof value === 'object'
          ? (value as Record<string, unknown>)[part]
          : undefined
    }
    const numeric = toNumber(value)
    if (numeric !== null) return numeric
    if (typeof value === 'string' && value) return value
  }
  return null
}

const sortPaths: Record<string, string[]> = {
  createdOn: ['timestamps.createdOn', 'createdOn', 'listDate'],
  updatedOn: ['timestamps.updatedOn', 'updatedOn'],
  soldDate: ['soldDate'],
  soldPrice: ['soldPrice'],
  sqft: ['details.sqft', 'details.numSqft', 'sqft'],
  listPrice: ['listPrice'],
  beds: ['details.numBedrooms', 'details.bedrooms', 'beds'],
  baths: ['details.numBathrooms', 'details.bathrooms', 'baths'],
  yearBuilt: ['details.yearBuilt', 'yearBuilt'],
  quality: ['overallQuality', 'quality'],
}

const compareValues = (
  a: number | string | null,
  b: number | string | null,
): number => {
  if (a === null) return b === null ? 0 : 1
  if (b === null) return -1
  if (typeof a === 'number' && typeof b === 'number') return a - b
  return String(a).localeCompare(String(b))
}

export const sortExactListings = (
  listings: Listing[],
  sortBy: string | undefined,
): Listing[] => {
  if (!sortBy || sortBy === 'random' || sortBy.startsWith('distance')) {
    return [...listings].sort((a, b) =>
      (listingKey(a) || '').localeCompare(listingKey(b) || ''),
    )
  }
  const direction = sortBy.endsWith('Desc') ? -1 : 1
  const field = sortBy.replace(/(?:Asc|Desc)$/, '')
  // SR-57: baths sort by full first, then half, across the whole merged set
  // (total/value math ranks 6 full + 2 half above 7 full). MLS
  // BathroomsFull/BathroomsHalf win when present, mirroring getBathrooms().
  if (field === 'baths') {
    const fullHalf = (listing: Listing): { full: number; half: number } => {
      const details = (listing.details ?? {}) as Record<string, unknown>
      const raw = (listing.raw ?? listing.mlsExtras ?? {}) as Record<string, unknown>
      const halfRaw = raw['BathroomsHalf'] ?? details['numBathroomsHalf']
      const half = Math.max(0, Number(halfRaw) || 0)
      const fullRaw = raw['BathroomsFull']
      const full =
        fullRaw !== undefined && fullRaw !== null && fullRaw !== ''
          ? Math.max(0, Number(fullRaw) || 0)
          : Math.max(0, (Number(details['numBathrooms']) || 0) - half)
      return { full, half }
    }
    return [...listings].sort((a, b) => {
      const bathsA = fullHalf(a)
      const bathsB = fullHalf(b)
      // `compared` is already B−A (descending); flip it for Asc.
      const compared =
        bathsB.full - bathsA.full || bathsB.half - bathsA.half
      if (compared) return sortBy.endsWith('Desc') ? compared : -compared
      return (listingKey(a) || '').localeCompare(listingKey(b) || '')
    })
  }
  const paths = sortPaths[field]
  if (!paths) return [...listings]
  return [...listings].sort((a, b) => {
    const compared = compareValues(getPath(a, paths), getPath(b, paths))
    if (compared) return compared * direction
    return (listingKey(a) || '').localeCompare(listingKey(b) || '')
  })
}

const summarizeSchools = (best: BestSchools) => {
  const summary: Record<string, { name: string; rating?: number }> = {}
  for (const level of ['elementary', 'middle', 'high'] as const) {
    const school = best[level]
    if (!school) continue
    summary[level] = {
      name: school.name,
      ...(typeof school.rating === 'number' ? { rating: school.rating } : {}),
    }
  }
  return summary
}

const mapLimit = async <T, R>(
  values: T[],
  limit: number,
  mapper: (value: T) => Promise<R>,
): Promise<R[]> => {
  const results = new Array<R>(values.length)
  let cursor = 0
  const workers = Array.from(
    { length: Math.min(limit, values.length) },
    async () => {
      while (cursor < values.length) {
        const index = cursor++
        results[index] = await mapper(values[index])
      }
    },
  )
  await Promise.all(workers)
  return results
}

// Grid constant must match schoolsLookup.ts GRID so cache keys align.
const SCHOOL_GRID = 200
const SCHOOL_WINDOW_SIZE = 100   // listings fetched from Repliers per "page" (its max)
const SCHOOL_LOOKUP_CONCURRENCY = 20  // concurrent LiveBy API calls

const toSchoolGridKey = (lat: number, lng: number) =>
  `${Math.round(lat * SCHOOL_GRID) / SCHOOL_GRID},${Math.round(lng * SCHOOL_GRID) / SCHOOL_GRID}`

export default class ExactSearchService {
  constructor(
    private listingsService: ListingsService,
    private schoolsLookupService: SchoolsLookupService,
  ) {}

  /**
   * Fast school-filter search. Instead of scanning ALL matching pages (which
   * can be tens of thousands of listings for large South FL bounding boxes),
   * this fetches a single inflated Repliers page, deduplicates lookup coords
   * by ~550 m grid cell, and runs LiveBy school checks at a bounded concurrency.
   *
   * `filters.map` must already have exclude-zone clipping applied before calling.
   */
  private async windowedSchoolSearch(
    filters: Omit<RplListingsSearchDto, 'app_state'>,
    schoolRating: number,
    schoolRatingMax: number,
    schoolLevel: SchoolLevelFilter,
    page: number,
    pageSize: number,
    includeListings: boolean,
    appState: RplListingsSearchDto['app_state'],
    sortBy?: string,
  ) {
    // ── 1. Fetch one inflated Repliers page ─────────────────────────────────
    const leanParams = {
      ...filters,
      app_state: appState,
      listings: true,
      fields:
        'mlsNumber,boardId,map,agents,listPrice,soldPrice,soldDate,listDate,updatedOn,timestamps,details,overallQuality',
      resultsPerPage: SCHOOL_WINDOW_SIZE,
      pageNum: page,
    } as RplListingsSearchDto
    const response = (await this.listingsService.search(
      leanParams,
    )) as RplListingsSearchResponse
    const rawListings = (response.listings || []) as Listing[]

    // ── 2. Deduplicate by grid cell (multiple listings in same building → 1 lookup) ──
    const byGridKey = new Map<string, { coords: { lat: number; lng: number } }>()
    for (const listing of rawListings) {
      const coords = coordsFor(listing)
      if (!coords) continue
      const key = toSchoolGridKey(coords.lat, coords.lng)
      if (!byGridKey.has(key)) byGridKey.set(key, { coords })
    }

    // ── 3. School lookup — bounded concurrency ───────────────────────────────
    type SchoolResult = Awaited<
      ReturnType<SchoolsLookupService['passesSchoolFilter']>
    >
    const schoolResultByKey = new Map<string, SchoolResult>()
    const uniqueEntries = [...byGridKey.entries()]
    await mapLimit(
      uniqueEntries,
      SCHOOL_LOOKUP_CONCURRENCY,
      async ([key, { coords }]) => {
        const result = await this.schoolsLookupService.passesSchoolFilter(
          coords.lat,
          coords.lng,
          { rating: schoolRating, maxRating: schoolRatingMax, level: schoolLevel },
        )
        schoolResultByKey.set(key, result)
      },
    )

    // ── 4. Apply filter ─────────────────────────────────────────────────────
    const schoolDataByMlsNumber: Record<
      string,
      Record<string, { name: string; rating?: number }>
    > = {}
    const passingLean: Listing[] = []
    const seenIds = new Set<string>()

    for (const listing of rawListings) {
      const id = listingKey(listing)
      if (!id || seenIds.has(id)) continue
      seenIds.add(id)
      const coords = coordsFor(listing)
      if (!coords) continue
      const key = toSchoolGridKey(coords.lat, coords.lng)
      const result = schoolResultByKey.get(key)
      if (result?.passes) {
        passingLean.push(listing)
        schoolDataByMlsNumber[id] = summarizeSchools(result.allBest)
      }
    }

    // ── 5. Sort + slice to requested page size ───────────────────────────────
    const sorted = sortExactListings(passingLean, sortBy)
    const count = sorted.length
    const sliced = includeListings ? sorted.slice(0, pageSize) : []

    // ── 6. Hydrate the final page with full listing data ─────────────────────
    let pageListings: Listing[] = sliced
    if (sliced.length && includeListings) {
      const pageIds = sliced
        .map((l) => listingKey(l))
        .filter((id): id is string => !!id)
      const hydrated = (await this.listingsService.search({
        ...filters,
        app_state: appState,
        mlsNumber: pageIds,
        listings: true,
        resultsPerPage: Math.max(1, pageIds.length),
        pageNum: 1,
      } as RplListingsSearchDto)) as RplListingsSearchResponse
      const byId = new Map<string, Listing>()
      for (const raw of hydrated.listings || []) {
        const l = raw as Listing
        const id = listingKey(l)
        if (id) byId.set(id, l)
      }
      pageListings = pageIds
        .map((id) => byId.get(id) ?? sliced.find((l) => listingKey(l) === id))
        .filter((l): l is Listing => !!l)
    }

    // totalBeforeSchoolFilter = actual Repliers total for the viewport (not just window size).
    // totalAfterSchoolFilter  = school-filtered count from the sampled window.
    // Guard: before must always be >= after (safety net against any future regression).
    const totalBefore = Math.max(response.count ?? rawListings.length, count)
    return {
      listings: pageListings,
      count,
      page,
      pageSize,
      numPages: Math.max(1, Math.ceil(count / pageSize)),
      statistics: {},
      totalBeforeSchoolFilter: totalBefore,
      totalAfterSchoolFilter: count,
      schoolDataByMlsNumber: Object.fromEntries(
        sliced
          .map((l) => listingKey(l))
          .filter((id): id is string => !!id)
          .filter((id) => schoolDataByMlsNumber[id])
          .map((id) => [id, schoolDataByMlsNumber[id]]),
      ),
    }
  }

  private async scanBranch(
    filters: Omit<RplListingsSearchDto, 'app_state'>,
  ): Promise<BranchResult> {
    const key = cacheKey(filters)
    const cached = branchCache.get(key)
    if (cached && cached.expiresAt > Date.now()) return cached.value
    const existing = inFlight.get(key)
    if (existing) return existing

    const promise = (async () => {
      const ids = new Set<string>()
      const listings = new Map<string, Listing>()
      let pageNum = 1
      let numPages = 1
      do {
        const response = (await withScanPermit(() =>
          this.listingsService.searchLean({
            ...filters,
            app_state: { user: {} },
            listings: true,
            fields:
              'mlsNumber,boardId,map,listPrice,soldPrice,soldDate,listDate,updatedOn,timestamps,details,overallQuality',
            resultsPerPage: SCAN_PAGE_SIZE,
            pageNum,
          } as RplListingsSearchDto),
        )) as RplListingsSearchResponse
        numPages = Math.max(1, Number(response.numPages) || 1)
        for (const raw of response.listings || []) {
          const listing = raw as Listing
          const id = listingKey(listing)
          if (!id) continue
          ids.add(id)
          if (!listings.has(id)) listings.set(id, listing)
        }
        pageNum += 1
      } while (pageNum <= numPages)
      const value = { ids, listings }
      branchCache.set(key, { value, expiresAt: Date.now() + CACHE_TTL_MS })
      return value
    })().finally(() => inFlight.delete(key))

    inFlight.set(key, promise)
    return promise
  }

  /**
   * One Repliers search when the school-zone map fits. Otherwise each disjoint
   * piece is searched on its own and the pages are merged in sort order.
   * A listing in the global top K is in the top K of its own piece, so fetching
   * K rows from each piece is enough to build that page.
   */
  private async searchBySchoolMaps(
    maps: string[],
    filters: Omit<RplListingsSearchDto, 'app_state'>,
    page: number,
    pageSize: number,
    includeListings: boolean,
    appState: RplListingsSearchDto['app_state'],
    sortBy?: string,
  ) {
    const empty = {
      count: 0,
      listings: [] as Listing[],
      page,
      pageSize,
      numPages: 0,
      statistics: {},
      totalBeforeSchoolFilter: 0,
      totalAfterSchoolFilter: 0,
      schoolDataByMlsNumber: {},
    }
    if (!maps.length) return empty

    const baseFilters = { ...filters }
    delete (baseFilters as { map?: unknown }).map

    if (maps.length === 1) {
      const response = (await this.listingsService.search({
        ...baseFilters,
        map: maps[0],
        mapOperator: 'OR',
        app_state: appState,
        listings: includeListings,
        resultsPerPage: pageSize,
        pageNum: page,
        ...(sortBy ? { sortBy: sortBy as any } : {}),
      } as unknown as RplListingsSearchDto)) as RplListingsSearchResponse
      const count = response.count ?? 0
      const responseListings = includeListings ? response.listings ?? [] : []
      return {
        listings: responseListings,
        count,
        page: response.page ?? page,
        pageSize: response.pageSize ?? pageSize,
        numPages: Math.max(1, Math.ceil(count / (response.pageSize ?? pageSize))),
        statistics: response.statistics ?? {},
        totalBeforeSchoolFilter: count,
        totalAfterSchoolFilter: count,
        schoolDataByMlsNumber: {},
      }
    }

    const needed = Math.max(1, page * pageSize)
    const chunkPageSize = Math.min(100, needed)
    const pagesNeeded = includeListings ? Math.ceil(needed / chunkPageSize) : 1
    const chunks = await mapLimit(maps, 3, async (map) => {
      let listings: Listing[] = []
      let count = 0
      for (let pageNum = 1; pageNum <= pagesNeeded; pageNum += 1) {
        const response = (await this.listingsService.search({
          ...baseFilters,
          map,
          mapOperator: 'OR',
          app_state: appState,
          listings: includeListings,
          resultsPerPage: includeListings ? chunkPageSize : 1,
          pageNum,
          ...(sortBy ? { sortBy: sortBy as any } : {}),
        } as unknown as RplListingsSearchDto)) as RplListingsSearchResponse
        count = response.count ?? listings.length
        if (!includeListings) break
        listings = listings.concat((response.listings ?? []) as Listing[])
        if (listings.length >= count || listings.length >= needed) break
      }
      return { listings, count }
    })

    const seen = new Set<string>()
    const merged: Listing[] = []
    for (const chunk of chunks) {
      for (const listing of chunk.listings) {
        const id = listingKey(listing)
        if (!id || seen.has(id)) continue
        seen.add(id)
        merged.push(listing)
      }
    }
    const count = chunks.reduce((sum, chunk) => sum + chunk.count, 0)
    const sorted = sortExactListings(merged, sortBy)
    const start = Math.max(0, page - 1) * pageSize
    return {
      listings: includeListings ? sorted.slice(start, start + pageSize) : [],
      count,
      page,
      pageSize,
      numPages: Math.max(1, Math.ceil(count / pageSize)),
      statistics: {},
      totalBeforeSchoolFilter: count,
      totalAfterSchoolFilter: count,
      schoolDataByMlsNumber: {},
    }
  }

  async search(request: ExactSearchRequest) {
    const {
      filters: suppliedFilters,
      amenitiesAnd = [],
      amenitiesOr = [],
      searchOr = [],
      searchOrGroups = [],
      schoolRadiusCenters = [],
      schoolRating,
      schoolRatingMax,
      schoolLevel = 'any',
      excludeZones: requestedExcludeZones = [],
      page = 1,
      pageSize = 24,
      listings: includeListings = true,
      sortBy,
      appState = { user: {} },
    } = request
    const filters = { ...suppliedFilters }
    delete (filters as Record<string, unknown>)['pageNum']
    delete (filters as Record<string, unknown>)['resultsPerPage']
    delete (filters as Record<string, unknown>)['listings']
    delete (filters as Record<string, unknown>)['aggregates']
    delete (filters as Record<string, unknown>)['cluster']
    delete (filters as Record<string, unknown>)['clusterFields']
    delete (filters as Record<string, unknown>)['clusterPrecision']
    delete (filters as Record<string, unknown>)['clusterLimit']
    delete (filters as Record<string, unknown>)['clusterListingsThreshold']
    delete (filters as Record<string, unknown>)['clusterStatistics']
    delete (filters as Record<string, unknown>)['aggregateStatistics']

    // School zones must clip to the caller's viewport, not the triangulated
    // exclusion mesh. That mesh is what pushes the Repliers body over 100KB.
    const viewportMap = filters.map

    if (requestedExcludeZones.length) {
      const allowedMap = buildAllowedMap(
        filters.map,
        requestedExcludeZones.map((zone) => zone.coords),
        SOUTH_FL_MAP,
      )
      if (!allowedMap) {
        return {
          count: 0,
          listings: [],
          page,
          pageSize,
          numPages: 0,
          statistics: {},
          totalBeforeSchoolFilter: 0,
          totalAfterSchoolFilter: 0,
          schoolDataByMlsNumber: {},
        }
      }
      filters.map = allowedMap as any
      filters.mapOperator = 'OR' as any
    }

    const schoolFilterActive =
      (typeof schoolRating === 'number' && schoolRating > 0) ||
      (typeof schoolRatingMax === 'number' && schoolRatingMax > 0)

    const bundled = buildBundledQueries({
      amenitiesAnd,
      amenitiesOr,
      searchOr,
      searchOrGroups,
      schoolRadiusCenters,
    })
    const exclusionTokens = [
      ...searchOr,
      ...searchOrGroups.flat(),
    ].filter(isExclusionToken)
    // Description exclusions are sent to Repliers as `not:` (see
    // buildBundledQueries / scan branches below); only non-description
    // exclusions still need the scan-and-subtract fallback.
    const descExcludeTerms = descriptionExclusionTerms(exclusionTokens)
    const otherExclusionTokens = exclusionTokens.filter(
      (token) => !isDescriptionExclusion(token),
    )
    const hasSyntheticBranches =
      amenitiesOr.length > 0 ||
      schoolRadiusCenters.length > 0 ||
      searchOr.length > 0 ||
      searchOrGroups.length > 0
    // Public remarks use one search pair per Repliers call. Several description
    // groups must fan out and intersect — never the native early path, even when
    // exclude zones are present (that path would drop the keywords and return
    // the unfiltered map count).
    const needsDescriptionAnd = requiresDescriptionAndAcrossGroups({
      searchOr,
      searchOrGroups,
    })
    const canBundleSynthetic = hasSyntheticBranches && !needsDescriptionAnd
    if (
      !needsDescriptionAnd &&
      (canBundleSynthetic || requestedExcludeZones.length > 0) &&
      otherExclusionTokens.length === 0 &&
      !schoolFilterActive
    ) {
      const requestParams = {
        ...filters,
        ...(bundled.globalAmenities
          ? { amenities: bundled.globalAmenities }
          : {}),
        app_state: appState,
        listings: includeListings,
        resultsPerPage: pageSize,
        pageNum: page,
        ...(sortBy ? { sortBy: sortBy as any } : {}),
      } as RplListingsSearchDto
      const response = (canBundleSynthetic
        ? await this.listingsService.searchBundled(
            withoutBundledConflicts(requestParams, bundled.queries),
            bundled.queries,
          )
        : await this.listingsService.search(
            requestParams,
          )) as RplListingsSearchResponse
      let count = response.count ?? 0
      let responseListings = includeListings ? response.listings ?? [] : []
      const effectivePageSize = response.pageSize ?? pageSize
      return {
        ...response,
        count,
        listings: responseListings,
        page: response.page ?? page,
        pageSize: effectivePageSize,
        numPages: Math.max(1, Math.ceil(count / effectivePageSize)),
        statistics: response.statistics ?? {},
        totalBeforeSchoolFilter: response.count ?? 0,
        totalAfterSchoolFilter: count,
        schoolDataByMlsNumber: {},
      }
    }

    // ── Fast path: school rating, no synthetic branches, no exclusion tokens ──
    // Uses the regional school zone cache to build a Repliers-level map polygon
    // filter — making school filtering work at the API level so map clusters,
    // pin counts, and listings grid all update correctly.
    // Falls back to windowed search while the cache is still warming.
    // School zones clip to the original viewport; exclusions are cut out of
    // that polygon instead of the triangulated allowed-map.
    if (
      schoolFilterActive &&
      !hasSyntheticBranches &&
      exclusionTokens.length === 0
    ) {
      const centers = await this.schoolsLookupService.getQualifyingCenters(
        schoolRating ?? 0,
        schoolLevel,
        schoolRatingMax ?? 0,
      )

      if (centers.length === 0) {
        // Cache is still warming — fall back to windowed per-listing lookup
        return await this.windowedSchoolSearch(
          filters,
          schoolRating ?? 0,
          schoolRatingMax ?? 0,
          schoolLevel,
          page,
          pageSize,
          includeListings,
          appState,
          sortBy,
        )
      }

      // Clip to the original viewport and cut exclusions out of the school
      // zones. The triangulated allowed-map is only for the non-school path.
      const schoolMap = buildSchoolMapPolygon(
        centers,
        viewportMap || SOUTH_FL_MAP,
        requestedExcludeZones.map((zone) => zone.coords),
      )

      if (schoolMap === null) {
        // No qualifying school zones intersect the current viewport
        return {
          count: 0,
          listings: [],
          page,
          pageSize,
          numPages: 0,
          statistics: {},
          totalBeforeSchoolFilter: 0,
          totalAfterSchoolFilter: 0,
          schoolDataByMlsNumber: {},
        }
      }

      return await this.searchBySchoolMaps(
        splitRepliersMap(schoolMap),
        filters,
        page,
        pageSize,
        includeListings,
        appState,
        sortBy,
      )
    }

    const groups: Array<Array<Omit<RplListingsSearchDto, 'app_state'>>> = []
    if (amenitiesAnd.length) {
      groups.push([{ ...filters, amenities: amenitiesAnd }])
    }
    if (amenitiesOr.length) {
      groups.push(
        amenitiesOr.map((token) => ({
          ...filters,
          amenities: [token],
        })),
      )
    }
    if (schoolRadiusCenters.length) {
      groups.push(
        schoolRadiusCenters.map((center) => ({
          ...filters,
          lat: center.lat,
          long: center.long,
          radius: center.radius,
        })),
      )
    }
    if (searchOr.length) {
      const positive = searchOr.filter((token) => !isExclusionToken(token))
      if (positive.length) {
      groups.push(
        positive.map((token) => ({
          ...filters,
          search: token.search,
          searchFields: token.searchFields,
        })),
      )
      }
    }
    for (const searchGroup of searchOrGroups) {
      const positive = searchGroup.filter((token) => !isExclusionToken(token))
      if (!positive.length) continue
      groups.push(
        positive.map((token) => ({
          ...filters,
          search: token.search,
          searchFields: token.searchFields,
        })),
      )
    }
    if (!groups.length) groups.push([filters])

    // Fan-out branches (e.g. several description groups ANDed) still scan,
    // but each scanned query carries the `not:` exclusions itself.
    if (descExcludeTerms.length) {
      for (const branches of groups) {
        for (let i = 0; i < branches.length; i++) {
          const branch = branches[i] as Record<string, unknown>
          if (branch.searchFields === DESCRIPTION_FIELD) {
            branches[i] = {
              ...branch,
              search: withDescriptionExclusions(
                String(branch.search ?? ''),
                descExcludeTerms,
              ),
            } as (typeof branches)[number]
          } else if (!branch.search) {
            branches[i] = {
              ...branch,
              search: withDescriptionExclusions('', descExcludeTerms),
              searchFields: DESCRIPTION_FIELD,
            } as (typeof branches)[number]
          }
        }
      }
    }

    const groupResults: BranchResult[] = []
    for (const branches of groups) {
      const scanned = await Promise.all(
        branches.map((branch) => this.scanBranch(branch)),
      )
      const listings = new Map<string, Listing>()
      for (const result of scanned) {
        for (const [id, listing] of result.listings) {
          if (!listings.has(id)) listings.set(id, listing)
        }
      }
      groupResults.push({
        ids: unionSets(scanned.map((result) => result.ids)),
        listings,
      })
    }

    let ids = intersectSets(groupResults.map((group) => group.ids))
    if (otherExclusionTokens.length && ids.size) {
      const excluded = await Promise.all(
        otherExclusionTokens.map((token) =>
          this.scanBranch({
            ...filters,
            ...exclusionClause(token),
          }),
        ),
      )
      const excludedIds = unionSets(excluded.map((result) => result.ids))
      ids = new Set([...ids].filter((id) => !excludedIds.has(id)))
    }
    const allListings = new Map<string, Listing>()
    for (const group of groupResults) {
      for (const [id, listing] of group.listings) {
        if (ids.has(id) && !allListings.has(id)) allListings.set(id, listing)
      }
    }

    const schoolDataByMlsNumber: Record<
      string,
      Record<string, { name: string; rating?: number }>
    > = {}
    if (schoolFilterActive) {
      const evaluated = await mapLimit([...ids], 8, async (id) => {
        const listing = allListings.get(id)!
        const coords = coordsFor(listing)
        if (!coords) return { id, passes: false, best: {} as BestSchools }
        const result = await this.schoolsLookupService.passesSchoolFilter(
          coords.lat,
          coords.lng,
          {
            rating: schoolRating ?? 0,
            maxRating: schoolRatingMax ?? 0,
            level: schoolLevel,
          },
        )
        return { id, passes: result.passes, best: result.allBest }
      })
      ids = new Set(evaluated.filter((item) => item.passes).map((item) => item.id))
      for (const item of evaluated) {
        if (item.passes) schoolDataByMlsNumber[item.id] = summarizeSchools(item.best)
      }
    }

    const exactListings = sortExactListings(
      [...ids].map((id) => allListings.get(id)!).filter(Boolean),
      sortBy,
    )
    const count = exactListings.length
    const start = Math.max(0, page - 1) * pageSize
    const leanPageListings = includeListings
      ? exactListings.slice(start, start + pageSize)
      : []
    let pageListings = leanPageListings
    if (leanPageListings.length) {
      const pageIds = leanPageListings
        .map((listing) => listingKey(listing))
        .filter((id): id is string => !!id)
      const hydrated = (await this.listingsService.search({
        ...filters,
        app_state: appState,
        mlsNumber: pageIds,
        listings: true,
        resultsPerPage: Math.max(1, pageIds.length),
        pageNum: 1,
      } as RplListingsSearchDto)) as RplListingsSearchResponse
      const byId = new Map<string, Listing>()
      for (const raw of hydrated.listings || []) {
        const listing = raw as Listing
        const id = listingKey(listing)
        if (id) byId.set(id, listing)
      }
      pageListings = pageIds
        .map((id) => byId.get(id) || allListings.get(id))
        .filter((listing): listing is Listing => !!listing)
    }

    return {
      listings: pageListings,
      count,
      page,
      pageSize,
      numPages: Math.max(1, Math.ceil(count / pageSize)),
      statistics: {},
      totalBeforeSchoolFilter: allListings.size,
      totalAfterSchoolFilter: count,
      schoolDataByMlsNumber: Object.fromEntries(
        pageListings
          .map((listing) => listingKey(listing))
          .filter((id): id is string => !!id)
          .filter((id) => schoolDataByMlsNumber[id])
          .map((id) => [id, schoolDataByMlsNumber[id]]),
      ),
    }
  }
}
