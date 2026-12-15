/**
 * Pure math for the ZIP code hub sync (services/zipProfiles.ts): medians from
 * Repliers aggregates and point-in-polygon for flood / CDD checks.
 */

/** FEMA polygons are fetched per grid cell of this size (degrees). */
export const TILE_DEG = 0.05

/** Median of a value → count map, e.g. Repliers aggregates { '1998': 3, '2004': 5 }. */
export function medianOfCounts(counts: Record<string, number>, min = -Infinity, max = Infinity): number | null {
  const rows = Object.entries(counts)
    .map(([k, n]) => [Number(k), Number(n) || 0] as const)
    .filter(([v, n]) => Number.isFinite(v) && v >= min && v <= max && n > 0)
    .sort((a, b) => a[0] - b[0])
  const total = rows.reduce((sum, [, n]) => sum + n, 0)
  if (total === 0) return null
  // Lower and upper middle values, averaged for an even total.
  const lowRank = Math.floor((total - 1) / 2)
  const highRank = Math.floor(total / 2)
  let seen = 0
  let low: number | null = null
  for (const [v, n] of rows) {
    if (low === null && seen + n > lowRank) low = v
    if (seen + n > highRank) return Math.round(((low ?? v) + v) / 2)
    seen += n
  }
  return null
}

/** Share (0-1) of counted values at or above `from`, ignoring values outside [min, max]. */
export function shareAtLeast(counts: Record<string, number>, from: number, min: number, max: number): number | null {
  let total = 0
  let hit = 0
  for (const [k, n] of Object.entries(counts)) {
    const v = Number(k)
    const c = Number(n) || 0
    if (!Number.isFinite(v) || v < min || v > max || c <= 0) continue
    total += c
    if (v >= from) hit += c
  }
  return total ? round3(hit / total) : null
}

export const round3 = (n: number) => Math.round(n * 1000) / 1000

/** Even-odd point in polygon over every ring (esri rings: outer + holes). */
export function pointInRings(lng: number, lat: number, rings: number[][][]): boolean {
  let inside = false
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]!
      const [xj, yj] = ring[j]!
      if (yi! > lat !== yj! > lat && lng < ((xj! - xi!) * (lat - yi!)) / (yj! - yi!) + xi!) inside = !inside
    }
  }
  return inside
}

export type Poly = { rings: number[][][]; bbox: [number, number, number, number]; name?: string }

export function toPoly(rings: number[][][], name?: string): Poly {
  let w = Infinity
  let s = Infinity
  let e = -Infinity
  let n = -Infinity
  for (const ring of rings) {
    for (const [x, y] of ring) {
      if (x! < w) w = x!
      if (x! > e) e = x!
      if (y! < s) s = y!
      if (y! > n) n = y!
    }
  }
  return { rings, bbox: [w, s, e, n], name }
}

export function polysContaining(lng: number, lat: number, polys: Poly[]): Poly[] {
  return polys.filter(
    (p) => lng >= p.bbox[0] && lng <= p.bbox[2] && lat >= p.bbox[1] && lat <= p.bbox[3] && pointInRings(lng, lat, p.rings),
  )
}

export function tileKey(lng: number, lat: number): string {
  return `${Math.floor(lng / TILE_DEG)}:${Math.floor(lat / TILE_DEG)}`
}

