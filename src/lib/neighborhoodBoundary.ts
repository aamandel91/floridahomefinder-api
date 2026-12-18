/**
 * Outlines for sub-neighborhoods drawn on the map in admin (Andy 2026-12-18).
 * Stored as `[lng, lat]` rings, the shape the admin map drawer and Repliers'
 * `map` filter both use. Only the outline (first ring) is kept.
 */
export type Boundary = [number, number][][]

/** Florida, with room to spare: a point outside it was drawn by mistake. */
const LNG = [-88, -79] as const
const LAT = [24, 31.5] as const
const MAX_POINTS = 500

/**
 * A clean outline from what the admin sent, or null when it isn't one:
 * at least 3 distinct points, all in Florida, rounded to about 10 cm, and
 * closed (last point = first).
 */
export function cleanBoundary(input: unknown): Boundary | null {
  if (!Array.isArray(input) || !Array.isArray(input[0])) return null
  const ring: [number, number][] = []
  for (const pt of input[0] as unknown[]) {
    if (!Array.isArray(pt) || pt.length < 2) return null
    const lng = Number(pt[0])
    const lat = Number(pt[1])
    if (!Number.isFinite(lng) || !Number.isFinite(lat)) return null
    if (lng < LNG[0] || lng > LNG[1] || lat < LAT[0] || lat > LAT[1]) return null
    const p: [number, number] = [Math.round(lng * 1e6) / 1e6, Math.round(lat * 1e6) / 1e6]
    const last = ring[ring.length - 1]
    if (!last || last[0] !== p[0] || last[1] !== p[1]) ring.push(p)
  }
  const first = ring[0]
  const last = ring[ring.length - 1]
  if (first && last && ring.length > 1 && first[0] === last[0] && first[1] === last[1]) ring.pop()
  if (ring.length < 3 || ring.length > MAX_POINTS) return null
  return [[...ring, ring[0]!]]
}

/** Repliers' `map` filter: homes inside the outline. */
export function boundaryMapParam(boundary: Boundary): string {
  return JSON.stringify(boundary.slice(0, 1))
}
