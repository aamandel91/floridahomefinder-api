import { Router, Request, Response, NextFunction } from 'express'
import { requireAdminApi } from '../middleware/auth.js'
import https from 'https'
import { ClubsRepository } from '../repository/clubs.js'
import { CitiesRepository } from '../repository/areas.js'
import { CitiesService } from '../services/areas.js'
import { repliersLocationsService, repliersListings } from '../services/instances.js'
import config from '../config.js'
import { computeBoundsFromAreas } from '../lib/searchAreaBounds.js'
import { repliersHeaders } from '../lib/repliersContext.js'
import { EXCLUDED_PROPERTY_STYLES } from '../config/excludedPropertyStyles.js'

const router = Router()

function getService() {
  return new CitiesService(new CitiesRepository(), new ClubsRepository())
}

// ─── Statistical outlier removal ────────────────────────────────────────────
// Removes coordinates that are outside Q1 - multiplier*IQR or Q3 + multiplier*IQR
// for either axis. A multiplier of 1.0 is tighter than the classic 1.5.
function removeOutliersOnce(
  points: [number, number][],
  multiplier: number,
): [number, number][] {
  if (points.length < 4) return points

  const lngs = points.map((p) => p[0]).sort((a, b) => a - b)
  const lats = points.map((p) => p[1]).sort((a, b) => a - b)
  const n = lngs.length

  const q1Idx = Math.floor(n * 0.25)
  const q3Idx = Math.floor(n * 0.75)

  const lngQ1 = lngs[q1Idx], lngQ3 = lngs[q3Idx]
  const latQ1 = lats[q1Idx], latQ3 = lats[q3Idx]

  const lngIqr = (lngQ3 - lngQ1) * multiplier
  const latIqr = (latQ3 - latQ1) * multiplier

  return points.filter(
    ([lng, lat]) =>
      lng >= lngQ1 - lngIqr &&
      lng <= lngQ3 + lngIqr &&
      lat >= latQ1 - latIqr &&
      lat <= latQ3 + latIqr,
  )
}

// Two-pass IQR outlier removal (1.5× — standard box-plot fence).
// Second pass catches cascading outliers that survived the first.
function removeOutliers(points: [number, number][]): [number, number][] {
  const pass1 = removeOutliersOnce(points, 1.5)
  return removeOutliersOnce(pass1, 1.5)
}
// Returns null if fewer than 3 distinct points are provided.
// Input/output: [lng, lat] pairs (GeoJSON convention).
function convexHull(points: [number, number][]): [number, number][] | null {
  const unique = Array.from(
    new Map(points.map((p) => [`${p[0]},${p[1]}`, p])).values()
  )
  if (unique.length < 3) return null

  // Sort by x then y
  unique.sort((a, b) => a[0] - b[0] || a[1] - b[1])

  const cross = (o: [number, number], a: [number, number], b: [number, number]) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

  const lower: [number, number][] = []
  for (const p of unique) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop()
    }
    lower.push(p)
  }

  const upper: [number, number][] = []
  for (let i = unique.length - 1; i >= 0; i--) {
    const p = unique[i]
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop()
    }
    upper.push(p)
  }

  lower.pop()
  upper.pop()
  const hull = [...lower, ...upper]
  if (hull.length < 3) return null
  // Close the ring
  hull.push(hull[0])
  return hull
}

// ─── Repliers admin endpoints ─────────────────────────────────────────────────

// GET /cities/repliers/cities — list all Repliers cities for the target counties (public)
router.get('/repliers/cities', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const cities = await repliersLocationsService.getCities()
    res.json(cities)
  } catch (err) {
    next(err)
  }
})

// POST /cities/repliers/cities-in-polygon — cities that have listings within a polygon
// Body: { polygon: [lng, lat][] }  (single outer ring, GeoJSON order)
// Returns the same shape as /repliers/cities but scoped to the polygon.
router.post('/repliers/cities-in-polygon', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { polygon } = req.body as { polygon?: [number, number][] }
    if (!polygon?.length) {
      // No polygon — fall back to the full city list
      const cities = await repliersLocationsService.getCities()
      return res.json(cities)
    }

    const boardIds: number[] = config.settings.defaults.boardId

    // GeoJSON polygons must be closed (first === last point).
    const ring = [...polygon]
    const first = ring[0], last = ring[ring.length - 1]
    if (first[0] !== last[0] || first[1] !== last[1]) ring.push(first)

    // Repliers requires `map` as a JSON string sent via GET query param —
    // passing an array object causes axios to serialize it incorrectly.
    const mapJson = JSON.stringify([ring])

    // Ask Repliers for all distinct city values for listings within the polygon
    const result = await repliersListings.search(
      {
        boardId: boardIds,
        map: mapJson as any,
        aggregates: 'address.city' as any,
        listings: false as any,
        status: ['A'],
      } as Parameters<typeof repliersListings.search>[0],
      false,
    )

    const aggs = (result as any).aggregates?.address?.city ?? {}
    const toTitle = (s: string) =>
      s.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase()).trim()

    const { activeCities } = await import('../config/activeMarkets.js')
    const cityCounty = new Map(
      activeCities.map((c) => [c.name.toLowerCase(), c.county] as const),
    )
    const cities = Object.keys(aggs)
      .filter((c) => c.trim() && (aggs[c] as number) >= 1)
      .sort()
      .map((c, idx) => {
        const name = toTitle(c)
        return {
          id: idx + 1,
          name,
          county: cityCounty.get(name.toLowerCase()) ?? '',
        }
      })

    res.json(cities)
  } catch (err) {
    next(err)
  }
})

// GET /cities/repliers/counties — unique county/area names with active listing counts (public)
router.get('/repliers/counties', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const boardIds: number[] = config.settings.defaults.boardId
    const counties = await repliersLocationsService.getCounties(boardIds)
    res.json(counties)
  } catch (err) {
    next(err)
  }
})

// POST /cities/repliers/bounds-from-areas — derive bounding box from county/city names
// via Google Geocoding. Body: { counties?: string[], cities?: string[] }
// Returns: { bounds: { minLng, maxLng, minLat, maxLat } }
router.post('/repliers/bounds-from-areas', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { counties = [], cities = [] } = req.body as {
      counties?: string[]
      cities?: string[]
    }

    const bounds = await computeBoundsFromAreas(counties, cities)
    res.json({ bounds })
  } catch (err) {
    next(err)
  }
})

// GET /cities/repliers/liveby-autocomplete?q=<search>&type=neighborhood
// Searches LiveBy via Repliers /locations with boundary=true so the caller can
// copy the official administrative polygon straight into the club boundary.
// LiveBy 2.8 (ticket 41).
router.get('/repliers/liveby-autocomplete', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const q = ((req.query.q as string) ?? '').trim()
    const type = ((req.query.type as string) ?? 'neighborhood').trim() || 'neighborhood'
    if (!q) return res.json([])

    const params = new URLSearchParams({
      name: q,
      type,
      source: 'LiveBy',
      boundary: 'true',
      resultsPerPage: '10',
    })
    const url = `${config.repliers.base_url}/locations?${params}`
    const apiRes = await fetch(url, {
      headers: repliersHeaders(),
    })
    if (!apiRes.ok) return res.json([])

    const json = await apiRes.json() as { locations?: Array<Record<string, unknown>> }
    const locations = json.locations ?? []

    const results = locations.map((loc) => {
      const addr = (loc['address'] ?? {}) as Record<string, unknown>
      return {
        name: String(loc['name'] ?? ''),
        locationId: String(loc['locationId'] ?? ''),
        city: String(addr['city'] ?? ''),
        geometry: extractLiveByGeometry((loc['map'] ?? {}) as Record<string, unknown>),
      }
    })

    res.json(results)
  } catch (err) {
    next(err)
  }
})

// GET /cities/repliers/neighborhoods?city=xxx — list Repliers neighborhoods
router.get('/repliers/neighborhoods', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const city = req.query.city as string | undefined
    const neighborhoods = await repliersLocationsService.getNeighborhoods(city)
    res.json(neighborhoods)
  } catch (err) {
    next(err)
  }
})

// GET /cities/repliers/ppc-subtypes?city=X&city=Y&minListings=5
// Counts property types and features within the selected cities, scoped to the
// admin-configured search area (counties + polygon). Same geographic constraints
// as /repliers/cities and /repliers/neighborhoods.
router.get('/repliers/ppc-subtypes', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const rawCities = req.query.city
    const cities: string[] = Array.isArray(rawCities)
      ? rawCities as string[]
      : rawCities
        ? [rawCities as string]
        : []
    const minListings = Math.max(1, Number(req.query.minListings ?? 1))

    const geoBase = await repliersLocationsService.buildGeoParams()
    const headers = repliersLocationsService.repliersHeaders

    function makeQs(extra: Record<string, string | string[]>): URLSearchParams {
      const p = new URLSearchParams(geoBase.toString())
      for (const c of cities) p.append('city', c)
      for (const [k, v] of Object.entries(extra)) {
        if (Array.isArray(v)) { for (const val of v) p.append(k, val) }
        else p.set(k, v)
      }
      p.set('listings', 'false')
      p.set('resultsPerPage', '1')
      return p
    }

    async function repliersSearch(extra: Record<string, string | string[]>): Promise<Record<string, unknown> | null> {
      const url = `${config.repliers.base_url}/listings?${makeQs(extra)}`
      try {
        const r = await fetch(url, { headers })
        if (!r.ok) return null
        return await r.json() as Record<string, unknown>
      } catch {
        return null
      }
    }

    const STYLE_CONDO        = ['Condominium', 'Apartment', 'Stock Cooperative']
    const STYLE_TOWNHOME     = ['Townhouse', 'Villa']
    const STYLE_MULTI_FAMILY = ['Multi Family', 'Duplex', 'Triplex', 'Quadruplex']
    const STYLE_LAND         = ['Unimproved Land', 'Agriculture']
    // Keep in sync with backend/src/config/excludedPropertyStyles.ts
    const EXCLUDED_STYLES    = new Set<string>(EXCLUDED_PROPERTY_STYLES)

    const [styleData, waterfrontData, poolData, luxuryData, rentalData, foreclosureData] =
      await Promise.all([
        repliersSearch({ status: 'A', aggregates: 'details.style' }),
        repliersSearch({ status: 'A', waterfront: 'Y' }),
        repliersSearch({ status: 'A', aggregates: 'details.swimmingPool' }),
        repliersSearch({ status: 'A', minPrice: '1000000' }),
        repliersSearch({ type: 'lease' }),
        repliersSearch({ status: 'A', search: 'foreclosure', searchFields: 'details.description' }),
      ])

    const styleBucket: Record<string, number> = (() => {
      const agg = styleData?.aggregates as Record<string, unknown> | undefined
      const d = agg?.details as Record<string, unknown> | undefined
      const s = d?.style ?? agg?.['details.style']
      return (s && typeof s === 'object') ? s as Record<string, number> : {}
    })()

    const countStyles = (styles: string[]) =>
      styles.reduce((acc, s) => acc + (styleBucket[s] ?? 0), 0)

    const knownSubStyles = new Set([...STYLE_CONDO, ...STYLE_TOWNHOME, ...STYLE_MULTI_FAMILY, ...STYLE_LAND])
    const residentialCount = Object.entries(styleBucket)
      .filter(([s]) => !knownSubStyles.has(s) && !EXCLUDED_STYLES.has(s))
      .reduce((acc, [, n]) => acc + n, 0)

    const poolBucket: Record<string, number> = (() => {
      const agg = poolData?.aggregates as Record<string, unknown> | undefined
      const b = (agg?.details as Record<string, unknown>)?.swimmingPool ?? agg?.['details.swimmingPool']
      return (b && typeof b === 'object') ? b as Record<string, number> : {}
    })()
    const poolCount = Object.entries(poolBucket)
      .filter(([k]) => k && k.toLowerCase() !== 'none')
      .reduce((a, [, n]) => a + n, 0)

    const getCount = (d: Record<string, unknown> | null) => Number(d?.count ?? 0)

    type SubTypeOption = {
      id: string; label: string; listingCount: number
      filters: Record<string, unknown>; category: string
    }
    const options: SubTypeOption[] = []

    const HOME_TYPES = [
      { id: 'residential',  label: 'Houses',       filters: { class: 'residential' },                  count: residentialCount },
      { id: 'townhome',     label: 'Townhomes',     filters: { style: STYLE_TOWNHOME },                 count: countStyles(STYLE_TOWNHOME) },
      { id: 'condo',        label: 'Condos/Co-ops', filters: { class: 'condo', style: STYLE_CONDO },    count: countStyles(STYLE_CONDO) },
      { id: 'multiFamily',  label: 'Multi-family',  filters: { style: STYLE_MULTI_FAMILY },             count: countStyles(STYLE_MULTI_FAMILY) },
      { id: 'land',         label: 'Lots / Land',   filters: { style: STYLE_LAND },                     count: countStyles(STYLE_LAND) },
    ]
    for (const ht of HOME_TYPES) {
      if (ht.count >= minListings) options.push({ id: ht.id, label: ht.label, listingCount: ht.count, filters: ht.filters, category: 'property-type' })
    }

    const featureCounts: Record<string, number> = {
      waterfront:   getCount(waterfrontData),
      pool:         poolCount,
      luxury:       getCount(luxuryData),
      rentals:      getCount(rentalData),
      foreclosures: getCount(foreclosureData),
    }
    const FEATURE_TYPES = [
      { id: 'waterfront',   label: 'Waterfront',    filters: { waterfront: 'Y' } },
      { id: 'pool',         label: 'Pool',           filters: { swimmingPool: ['Y'] } },
      { id: 'luxury',       label: 'Luxury ($1M+)',  filters: { minPrice: 1000000 } },
      { id: 'rentals',      label: 'Rentals',        filters: { type: 'lease' } },
      { id: 'foreclosures', label: 'Foreclosures',   filters: { status: 'A', search: 'foreclosure', searchFields: 'details.description' } },
    ]
    for (const f of FEATURE_TYPES) {
      const count = featureCounts[f.id] ?? 0
      if (count >= minListings) options.push({ id: f.id, label: f.label, listingCount: count, filters: f.filters, category: 'feature' })
    }

    res.json({ options, citiesChecked: cities, totalOptions: options.length })
  } catch (err) {
    next(err)
  }
})

// ── Google Maps Geocoding helper ────────────────────────────────────────────
// Returns bounds (NE + SW corners) and place types for a query using the Geocoding API.
function fetchGoogleBounds(
  query: string,
): Promise<{ ne: [number, number]; sw: [number, number]; types: string[] } | null> {
  const key = config.googlemaps.key
  if (!key) return Promise.resolve(null)

  const url =
    `${config.googlemaps.base_url}/geocode/json` +
    `?address=${encodeURIComponent(query)}` +
    `&key=${key}`

  return new Promise((resolve) => {
    https
      .get(url, (res) => {
        let data = ''
        res.on('data', (chunk: string) => (data += chunk))
        res.on('end', () => {
          try {
            const json = JSON.parse(data)
            const result = json.results?.[0]
            if (!result) return resolve(null)
            // Prefer bounds (full administrative extent) over viewport (display hint)
            const geo = result.geometry?.bounds ?? result.geometry?.viewport
            if (!geo) return resolve(null)
            resolve({
              ne: [geo.northeast.lng as number, geo.northeast.lat as number],
              sw: [geo.southwest.lng as number, geo.southwest.lat as number],
              types: (result.types ?? []) as string[],
            })
          } catch {
            resolve(null)
          }
        })
      })
      .on('error', () => resolve(null))
  })
}

// Place types that confirm Google matched a real city-level place
const CITY_TYPES = new Set(['locality', 'administrative_area_level_3', 'sublocality'])

// Place types that confirm Google matched a real neighborhood-level place
// (not a fallback to the parent city or county)
const NEIGHBORHOOD_TYPES = new Set([
  'neighborhood', 'sublocality', 'sublocality_level_1',
  'sublocality_level_2', 'sublocality_level_3',
  'premise', 'natural_feature', 'point_of_interest',
])

function boundsToRing(
  ne: [number, number],
  sw: [number, number],
): [number, number][] {
  const [eLng, nLat] = ne
  const [wLng, sLat] = sw
  return [
    [wLng, sLat],
    [eLng, sLat],
    [eLng, nLat],
    [wLng, nLat],
    [wLng, sLat],
  ]
}

// ─── LiveBy boundary lookup ─────────────────────────────────────────────────
// LiveBy (via Repliers /locations) is the only source that returns true
// administrative polygons, so it is tried before the Google bbox and the
// listing-hull fallback.

interface LiveByGeometry {
  type: 'Polygon' | 'MultiPolygon'
  coordinates: number[][][] | number[][][][]
}

/** Pull a GeoJSON geometry out of a Repliers location's `map` field. */
function extractLiveByGeometry(rawMap: Record<string, unknown>): LiveByGeometry | null {
  // Two observed shapes:
  //   1. Explicit GeoJSON: { type: 'Polygon'|'MultiPolygon', coordinates }
  //   2. Bare coordinates array → Polygon / MultiPolygon by nesting depth
  if (
    (rawMap['type'] === 'Polygon' || rawMap['type'] === 'MultiPolygon') &&
    Array.isArray(rawMap['coordinates'])
  ) {
    return {
      type: rawMap['type'] as LiveByGeometry['type'],
      coordinates: rawMap['coordinates'] as LiveByGeometry['coordinates'],
    }
  }
  const c = rawMap['coordinates']
  if (!Array.isArray(c) || c.length === 0) return null
  const first = c[0]
  if (!Array.isArray(first)) return null
  const second = (first as unknown[])[0]
  if (!Array.isArray(second)) return null
  const third = (second as unknown[])[0]
  return {
    type: Array.isArray(third) ? 'MultiPolygon' : 'Polygon',
    coordinates: c as LiveByGeometry['coordinates'],
  } as LiveByGeometry
}

/** Flatten a LiveBy geometry to the app's `[ring][]` boundary format. */
function liveByGeometryToBoundary(geometry: LiveByGeometry): [number, number][][] | null {
  if (geometry.type === 'Polygon') {
    const rings = geometry.coordinates as [number, number][][]
    return rings.length ? [rings[0]] : null
  }
  const polys = geometry.coordinates as [number, number][][][]
  const outer = polys.map((p) => p[0]).filter(Boolean) as [number, number][][]
  return outer.length ? outer : null
}

const normalizePlace = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/**
 * Look up a LiveBy polygon for a place name. Returns the geometry plus the
 * matched location name, or null when nothing usable came back.
 * Mirrors LiveBy's own autocomplete ranking: exact name first, then the first
 * result whose name contains the query as a whole word.
 */
async function fetchLiveByBoundary(
  name: string,
  type: 'city' | 'neighborhood',
  parentCity?: string,
): Promise<{ boundary: [number, number][][]; matchedName: string } | null> {
  const params = new URLSearchParams({
    name,
    type,
    source: 'LiveBy',
    boundary: 'true',
    resultsPerPage: '10',
  })
  if (parentCity) params.append('city', parentCity)

  const apiRes = await fetch(`${config.repliers.base_url}/locations?${params.toString()}`, {
    headers: repliersHeaders(),
  })
  if (!apiRes.ok) return null

  const json = (await apiRes.json()) as { locations?: Array<Record<string, unknown>> }
  const locations = json.locations ?? []
  if (!locations.length) return null

  const candidates = locations.map((loc) => {
    const addr = (loc['address'] ?? {}) as Record<string, unknown>
    return {
      name: String(loc['name'] ?? ''),
      city: String(addr['city'] ?? ''),
      geometry: extractLiveByGeometry((loc['map'] ?? {}) as Record<string, unknown>),
    }
  })

  const target = normalizePlace(name)
  const parent = parentCity ? normalizePlace(parentCity) : ''
  const inParentCity = (c: { city: string }) =>
    !parent || !c.city || normalizePlace(c.city) === parent
  const pattern = new RegExp(`(^| )${target.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}( |$)`)

  const ranked =
    candidates.find((c) => normalizePlace(c.name) === target && inParentCity(c)) ??
    candidates.find((c) => normalizePlace(c.name) === target) ??
    candidates.find((c) => pattern.test(normalizePlace(c.name)) && inParentCity(c)) ??
    null

  if (!ranked?.geometry) return null
  const boundary = liveByGeometryToBoundary(ranked.geometry)
  if (!boundary) return null
  return { boundary, matchedName: ranked.name }
}

// POST /cities/repliers/polygon — build a boundary polygon for a city or neighborhood.
// Strategy:
//   1. LiveBy administrative polygon          (true polygons, highest accuracy)
//   2. Google Maps Geocoding API → geometry.bounds  (bbox fallback)
//   3. Listing-coordinate convex hull               (fallback for MLS-only subdivisions)
// Body: { type: 'city'|'neighborhood', name: string, city?: string }
router.post('/repliers/polygon', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { type, name, city: parentCity } = req.body as {
      type?: string; name?: string; city?: string
    }
    if (!type || !name) {
      return res.status(400).json({ message: 'type and name are required' })
    }
    if (type !== 'city' && type !== 'neighborhood') {
      return res.status(400).json({ message: 'type must be city or neighborhood' })
    }

    // ── 1. Try LiveBy administrative polygon ────────────────────────────────
    const liveBy = await fetchLiveByBoundary(name, type, parentCity)
    if (liveBy) {
      return res.json({
        polygon: liveBy.boundary,
        source: 'liveby',
        matchedName: liveBy.matchedName,
        count: 0,
        usedCount: 0,
      })
    }

    // ── 2. Google Maps Geocoding bbox ────────────────────────────────────────
    const googleQuery =
      type === 'city'
        ? `${name}, Florida, USA`
        : parentCity
          ? `${name}, ${parentCity}, Florida, USA`
          : `${name}, Florida, USA`

    const bounds = await fetchGoogleBounds(googleQuery)
    if (bounds) {
      const validTypes = type === 'city' ? CITY_TYPES : NEIGHBORHOOD_TYPES
      const matched = bounds.types.some((t) => validTypes.has(t))
      if (matched) {
        return res.json({
          polygon: [boundsToRing(bounds.ne, bounds.sw)],
          source: 'google',
          count: 0,
          usedCount: 0,
        })
      }
    }

    // ── 3. Fallback: convex hull from listing coordinates ────────────────────
    const boardIds: number[] = config.settings.defaults.boardId

    const baseParams: Record<string, unknown> = {
      boardId: boardIds,
      fields: 'map',
      resultsPerPage: 100, // `pageSize` is not a Repliers param; 100 is its max
      listings: true,
      status: ['A', 'U'],
    }

    if (type === 'city') {
      baseParams['city'] = [name]
    } else {
      baseParams['neighborhood'] = [name]
    }

    // Paginate through all available pages (cap at 2 000 listings to stay responsive)
    const rawCoords: [number, number][] = []
    let page = 1
    let numPages = 1
    const MAX_LISTINGS = 2000

    do {
      const result = await repliersListings.search(
        { ...baseParams, pageNum: page } as Parameters<typeof repliersListings.search>[0],
        true,
      )
      for (const listing of result.listings ?? []) {
        const lat = parseFloat(listing.map?.latitude as string)
        const lng = parseFloat(listing.map?.longitude as string)
        if (isFinite(lat) && isFinite(lng) && lat !== 0 && lng !== 0) {
          rawCoords.push([lng, lat])
        }
      }
      numPages = result.numPages ?? 1
      page++
    } while (page <= numPages && rawCoords.length < MAX_LISTINGS)

    const count = rawCoords.length

    // Deduplicate coordinates — condo buildings stack all units at one point
    const uniqueMap = new Map<string, [number, number]>()
    for (const p of rawCoords) uniqueMap.set(`${p[0]},${p[1]}`, p)
    const unique = Array.from(uniqueMap.values())

    const filtered = unique.length >= 10 ? removeOutliers(unique) : unique

    if (filtered.length >= 3) {
      const hull = convexHull(filtered)
      if (hull) {
        return res.json({ polygon: [hull], source: 'listings', count, usedCount: filtered.length })
      }
    }

    if (filtered.length === 2) {
      const buffer = 0.003
      const [p1, p2] = filtered
      const ring: [number, number][] = [
        [Math.min(p1[0], p2[0]) - buffer, Math.min(p1[1], p2[1]) - buffer],
        [Math.max(p1[0], p2[0]) + buffer, Math.min(p1[1], p2[1]) - buffer],
        [Math.max(p1[0], p2[0]) + buffer, Math.max(p1[1], p2[1]) + buffer],
        [Math.min(p1[0], p2[0]) - buffer, Math.max(p1[1], p2[1]) + buffer],
        [Math.min(p1[0], p2[0]) - buffer, Math.min(p1[1], p2[1]) - buffer],
      ]
      return res.json({ polygon: [ring], source: 'listings', count, usedCount: filtered.length })
    }

    if (filtered.length === 1) {
      const [lng, lat] = filtered[0]
      const buffer = 0.003
      const ring: [number, number][] = [
        [lng - buffer, lat - buffer], [lng + buffer, lat - buffer],
        [lng + buffer, lat + buffer], [lng - buffer, lat + buffer],
        [lng - buffer, lat - buffer],
      ]
      return res.json({ polygon: [ring], source: 'listings', count, usedCount: 1 })
    }

    return res.json({ polygon: null, source: null, count, usedCount: 0 })
  } catch (err) {
    next(err)
  }
})

// ─── City CRUD ──────────────────────────────────────────────────────────────

function parseContentOnly(value: unknown): boolean {
  return value === 'true' || value === '1'
}

/**
 * GET /cities-admin — list cities.
 *
 * Query params:
 *   status      — 'published' (default) | 'draft'
 *   featured    — 'true' to return featured only
 *   withContent — 'true' applies the parent-page gate (published AND
 *                 description/guide/image present), falling back to the full
 *                 published list when nothing has been authored yet.
 */
router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const svc = getService()
    const featured = req.query.featured === 'true' ? true : undefined
    const statusParam = req.query.status as string | undefined
    const status = statusParam === 'draft' ? 'draft' : 'published'
    const result = await svc.getCities({
      status,
      featured,
      withContentOnly: parseContentOnly(req.query.withContent),
    })
    res.json(result)
  } catch (err) {
    next(err)
  }
})

// GET /cities-admin/slug/:slug — city by slug (legacy `/areas/slug/:slug`)
router.get('/slug/:slug', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const svc = getService()
    const city = await svc.getCityBySlug(req.params.slug)
    res.json(city)
  } catch (err) {
    next(err)
  }
})

// GET /cities-admin/:id
router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const svc = getService()
    const city = await svc.getCityById(req.params.id)
    res.json(city)
  } catch (err) {
    next(err)
  }
})

// Admin: create city
router.post('/', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const svc = getService()
    const city = await svc.createCity(req.body)
    res.status(201).json(city)
  } catch (err) {
    next(err)
  }
})

// Admin: update city
router.put('/:id', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const svc = getService()
    const city = await svc.updateCity(req.params.id, req.body)
    res.json(city)
  } catch (err) {
    next(err)
  }
})

// Admin: delete city (cascades to its clubs)
router.delete('/:id', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const svc = getService()
    await svc.deleteCity(req.params.id)
    res.json({ success: true })
  } catch (err) {
    next(err)
  }
})

export default router
