/**
 * Club boundary handling for club pages (issue: club pages showed city-wide data).
 *
 * A club's geographic scope is its boundary polygon — stored either as
 * `repliersFilters.map` (search-specific polygon) or as `Club.boundary`
 * (display/admin polygon). Both use [lng, lat] coordinates, but the nesting
 * varies in the wild:
 *   - [ring]                 single polygon, one outer ring
 *   - [ring, ring, ...]      list of outer rings (LiveBy MultiPolygon import
 *                            flattens each part to its outer ring)
 *   - [[ring], [ring]]       MultiPolygon-style list of polygons
 *
 * These helpers normalise all of those to a list of outer rings, test points
 * against them, and serialise them the way Repliers expects its `map`
 * parameter (a MultiPolygon: every ring wrapped in its own polygon — a bare
 * [ring, ring] array is parsed by Repliers as one polygon whose second ring
 * is a hole, which would silently exclude most of a multi-part club).
 */

export type LngLat = [number, number]

const isPoint = (v: unknown): v is LngLat =>
  Array.isArray(v) && v.length === 2 && typeof v[0] === 'number' && typeof v[1] === 'number'

/** Extract the outer ring(s) from any of the boundary nestings described above. */
export function outerRings(boundary: unknown): LngLat[][] {
  if (!Array.isArray(boundary)) return []
  const rings: LngLat[][] = []
  for (const entry of boundary as unknown[]) {
    if (!Array.isArray(entry) || entry.length === 0) continue
    if (isPoint(entry[0])) {
      // entry is a ring: [[lng, lat], ...]
      rings.push(entry as LngLat[])
    } else if (Array.isArray(entry[0]) && entry[0].length > 0 && isPoint(entry[0][0])) {
      // entry is a polygon: [[ring], [hole], ...] — keep the outer ring only
      rings.push(entry[0] as LngLat[])
    } else if (Array.isArray(entry[0]) && Array.isArray(entry[0][0])) {
      // entry is a MultiPolygon part wrapped one level deeper: [[[ring]]]
      const inner = outerRings(entry)
      rings.push(...inner)
    }
  }
  return rings.filter((ring) => ring.length >= 3)
}

/** Ray-casting point-in-polygon for a [lng, lat] point against a [lng, lat] ring. */
export function pointInRing(point: LngLat, ring: LngLat[]): boolean {
  const [px, py] = point
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!
    const [xj, yj] = ring[j]!
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
      inside = !inside
    }
  }
  return inside
}

export function isInsideBoundary(point: LngLat, boundary: unknown): boolean {
  return outerRings(boundary).some((ring) => pointInRing(point, ring))
}

/**
 * Serialise a boundary as the Repliers `map` parameter: a JSON string of a
 * MultiPolygon (`[[ring], [ring], ...]`), so every club part is an OR branch
 * rather than a hole in the first polygon. Returns undefined when there is
 * no usable ring.
 */
export function toRepliersMapParam(boundary: unknown): string | undefined {
  const rings = outerRings(boundary)
  if (!rings.length) return undefined
  return JSON.stringify(rings.map((ring) => [ring]))
}

/** The boundary that scopes a club's listings: repliersFilters.map, then Club.boundary. */
export function effectiveClubBoundary(club: {
  boundary?: unknown
  repliersFilters?: { map?: unknown } | null
}): unknown {
  const map = club.repliersFilters?.map
  if (outerRings(map).length) return map
  if (outerRings(club.boundary).length) return club.boundary
  return undefined
}

function listingPoint(listing: unknown): LngLat | null {
  const lat = parseFloat((listing as any)?.map?.latitude)
  const lng = parseFloat((listing as any)?.map?.longitude)
  if (!isFinite(lat) || !isFinite(lng)) return null
  return [lng, lat]
}

function listingNeighborhood(listing: unknown): string {
  const name = (listing as { address?: { neighborhood?: unknown } } | null)?.address?.neighborhood
  return typeof name === 'string' ? name : ''
}

function listingZip(listing: unknown): string {
  const zip = (listing as { address?: { zip?: unknown } } | null)?.address?.zip
  if (typeof zip === 'number') return String(zip)
  return typeof zip === 'string' ? zip.trim() : ''
}

/**
 * Post-filter fetched listings to the club boundary (and out of the exclude
 * boundary). Repliers' `map` parameter is the primary scope, but it is not
 * trusted on its own: any listing whose coordinates fall outside the club
 * boundary is dropped here, so a club page can never render a non-club home
 * (e.g. a city-wide listing that slipped through a city-only filter).
 *
 * Listings without usable coordinates are dropped when an include boundary
 * exists — they cannot be verified as inside the club. Without an include
 * boundary they are kept (existing exclude-only behaviour).
 */
export function filterListingsToClubBoundary<T>(
  listings: T[],
  opts: {
    boundary?: unknown
    excludeBoundary?: unknown
    /** MLS neighborhood names that sit inside a loose polygon but are not the club. */
    excludeNeighborhoods?: RegExp[]
    /** Zips the polygon reaches that are outside the club. */
    excludeZips?: string[]
  }
): { listings: T[]; dropped: number } {
  const include = outerRings(opts.boundary)
  const exclude = outerRings(opts.excludeBoundary)
  const excludeNeighborhoods = opts.excludeNeighborhoods ?? []
  const excludedZips = new Set((opts.excludeZips ?? []).map((zip) => zip.trim()).filter(Boolean))
  if (!include.length && !exclude.length && !excludeNeighborhoods.length && !excludedZips.size) {
    return { listings, dropped: 0 }
  }

  const kept = listings.filter((listing) => {
    if (excludeNeighborhoods.length) {
      const name = listingNeighborhood(listing)
      if (name && excludeNeighborhoods.some((pattern) => pattern.test(name))) return false
    }
    if (excludedZips.size) {
      const zip = listingZip(listing)
      if (zip && excludedZips.has(zip)) return false
    }
    const point = listingPoint(listing)
    if (include.length) {
      if (!point) return false
      if (!include.some((ring) => pointInRing(point, ring))) return false
    }
    if (point && exclude.length && exclude.some((ring) => pointInRing(point, ring))) {
      return false
    }
    return true
  })
  return { listings: kept, dropped: listings.length - kept.length }
}

/** Moores Landing (Lenmore Dr) — editable via admin `excludeBoundary`. */
const CLUB_EXCLUDE_PRESETS: Record<string, [number, number][][]> = {
  'admirals-cove': [
    [
      [-80.0845, 26.8985],
      [-80.071, 26.8985],
      [-80.071, 26.9075],
      [-80.0845, 26.9075],
      [-80.0845, 26.8985],
    ],
  ],
}

/** First saved Moores Landing cutout was north of Admirals Cove (wrong pocket). */
function isStaleAdmiralsMooresLandingExclude(boundary: unknown): boolean {
  const anchor = outerRings(boundary)[0]?.[0]
  if (!anchor) return false
  return Math.abs(anchor[0] - -80.0905) < 1e-4 && Math.abs(anchor[1] - 26.9315) < 1e-4
}

export function resolveClubExcludeBoundary(club: {
  slug: string
  excludeBoundary?: unknown
}): [number, number][][] | undefined {
  const preset = CLUB_EXCLUDE_PRESETS[club.slug]
  if (outerRings(club.excludeBoundary).length) {
    if (
      club.slug === 'admirals-cove' &&
      preset &&
      isStaleAdmiralsMooresLandingExclude(club.excludeBoundary)
    ) {
      return preset
    }
    return club.excludeBoundary as [number, number][][]
  }
  return preset
}

/** Admin / migration: current request-time cutout for a club slug. */
export function clubExcludePreset(slug: string): [number, number][][] | undefined {
  return CLUB_EXCLUDE_PRESETS[slug]
}
