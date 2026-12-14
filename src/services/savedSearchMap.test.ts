import assert from 'node:assert/strict'

import { parseRepliersMap } from '../lib/polygonSearch.js'
import { savedSearchAreas, savedSearchMap } from './savedSearchMap.js'

const box = (w: number, s: number, e: number, n: number): number[][] => [
  [w, n], [e, n], [e, s], [w, s], [w, n],
]
const inside = (map: string, lng: number, lat: number) =>
  parseRepliersMap(map).some((ring) => {
    let hit = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]!
      const [xj, yj] = ring[j]!
      if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) hit = !hit
    }
    return hit
  })

// No area saved: no map, so the search keeps its city/zip filters only.
assert.equal(savedSearchMap([], undefined), undefined)

// One drawn area: listings inside it only.
const lakeIda = box(-80.10, 26.46, -80.07, 26.48)
const one = savedSearchMap([{ type: 'include', coords: lakeIda }])!
assert.ok(inside(one, -80.085, 26.47))
assert.ok(!inside(one, -80.2, 26.1))

// Two drawn areas in one search: both count.
const weston = box(-80.42, 26.08, -80.36, 26.12)
const two = savedSearchMap([
  { type: 'include', coords: lakeIda },
  { type: 'include', coords: weston },
])!
assert.ok(inside(two, -80.085, 26.47))
assert.ok(inside(two, -80.39, 26.10))
assert.ok(!inside(two, -80.2, 26.3))

// Exclude area cut out of the include area.
const cut = savedSearchMap([
  { type: 'include', coords: box(-80.2, 26.0, -80.0, 26.2) },
  { type: 'exclude', coords: box(-80.1, 26.0, -80.0, 26.2) },
])!
assert.ok(inside(cut, -80.15, 26.1))
assert.ok(!inside(cut, -80.05, 26.1))

// Exclude only: all of South Florida minus that area.
const exOnly = savedSearchMap([{ type: 'exclude', coords: box(-80.1, 26.0, -80.0, 26.2) }])!
assert.ok(inside(exOnly, -80.3, 26.5))
assert.ok(!inside(exOnly, -80.05, 26.1))

// Exclude covers the whole area: null (no matches).
assert.equal(
  savedSearchMap([
    { type: 'include', coords: box(-80.1, 26.0, -80.0, 26.2) },
    { type: 'exclude', coords: box(-80.2, 25.9, -79.9, 26.3) },
  ]),
  null,
)

// Saved map view (no drawing) limits to that view.
const view = savedSearchMap([], { ne: [-80.0, 26.2], sw: [-80.2, 26.0] })!
assert.ok(inside(view, -80.1, 26.1))
assert.ok(!inside(view, -80.3, 26.5))

console.log('savedSearchMap tests passed')

// A lead search saved with only a map view: the agent editor gets it as one named area.
const viewZones = savedSearchAreas([], { ne: [-80.0, 26.5], sw: [-80.2, 26.3] })
assert.equal(viewZones.length, 1)
assert.equal(viewZones[0]?.name, 'Map view when saved')
const drawnZones = [{ type: 'include' as const, coords: [[0, 0], [1, 0], [1, 1], [0, 0]] }]
assert.deepEqual(savedSearchAreas(drawnZones, { ne: [1, 1], sw: [0, 0] }), drawnZones)
