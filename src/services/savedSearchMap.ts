import type { IMapBounds, IPolygonZone } from '../models/SavedSearch.js'
import { buildAllowedMap, SOUTH_FL_MAP, type Ring } from '../lib/polygonSearch.js'

/**
 * Repliers `map` for a saved search's area: its drawn include areas (or the
 * saved map view when none were drawn) minus its exclude areas.
 *
 * Returns undefined when the search has no area (city/zip-only searches),
 * and null when the exclude areas cover the whole include area.
 */
export function savedSearchMap(
  polygons: IPolygonZone[] = [],
  mapBounds?: IMapBounds,
): string | null | undefined {
  const rings = (type: IPolygonZone['type']) =>
    polygons.filter((z) => z.type === type).map((z) => z.coords as Ring)
  const includes = rings('include')
  const excludes = rings('exclude')

  let inclusion: Ring[] = includes
  if (!inclusion.length && mapBounds) {
    const { ne, sw } = mapBounds
    inclusion = [[
      [sw[0], ne[1]],
      [ne[0], ne[1]],
      [ne[0], sw[1]],
      [sw[0], sw[1]],
      [sw[0], ne[1]],
    ]]
  }
  if (!inclusion.length && !excludes.length) return undefined

  return buildAllowedMap(
    inclusion.length ? JSON.stringify(inclusion) : null,
    excludes,
    SOUTH_FL_MAP,
  )
}

/**
 * The search's area as zones an agent can edit: its drawn areas, or the map
 * view it was saved with (as one include area) when none were drawn.
 */
export function savedSearchAreas(
  polygons: IPolygonZone[] = [],
  mapBounds?: IMapBounds,
): IPolygonZone[] {
  if (polygons.some((z) => z.type === 'include') || !mapBounds) return polygons
  const { ne, sw } = mapBounds
  const view: IPolygonZone = {
    type: 'include',
    name: 'Map view when saved',
    coords: [
      [sw[0], ne[1]],
      [ne[0], ne[1]],
      [ne[0], sw[1]],
      [sw[0], sw[1]],
      [sw[0], ne[1]],
    ],
  }
  return [view, ...polygons]
}
