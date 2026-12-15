import { test } from 'node:test'
import assert from 'node:assert/strict'
import { medianOfCounts, pointInRings, polysContaining, shareAtLeast, tileKey, toPoly } from './zipProfileMath.js'
import { ALL_ZIPS, ZIP_COUNTY } from '../config/southFloridaZips.js'

test('medianOfCounts: odd and even totals, bounds', () => {
  assert.equal(medianOfCounts({ '1990': 1, '2000': 1, '2010': 1 }), 2000)
  assert.equal(medianOfCounts({ '1990': 2, '2010': 2 }), 2000)
  assert.equal(medianOfCounts({ '0': 5, '1990': 1, '2010': 2 }, 1850, 2027), 2010)
  assert.equal(medianOfCounts({}), null)
  // Repliers fee aggregates mix integer and decimal keys.
  assert.equal(medianOfCounts({ '250': 1, '415.33': 1, '500': 1 }), 415)
})

test('shareAtLeast: built 2002 or later', () => {
  assert.equal(shareAtLeast({ '1995': 3, '2002': 1, '2020': 4, '0': 9 }, 2002, 1850, 2027), 0.625)
  assert.equal(shareAtLeast({}, 2002, 1850, 2027), null)
})

test('pointInRings: square with a hole', () => {
  const outer = [[0, 0], [10, 0], [10, 10], [0, 10], [0, 0]]
  const hole = [[4, 4], [6, 4], [6, 6], [4, 6], [4, 4]]
  assert.equal(pointInRings(1, 1, [outer, hole]), true)
  assert.equal(pointInRings(5, 5, [outer, hole]), false)
  assert.equal(pointInRings(11, 5, [outer, hole]), false)
})

test('polysContaining uses bbox then rings, keeps names', () => {
  const a = toPoly([[[0, 0], [1, 0], [1, 1], [0, 1], [0, 0]]], 'A CDD')
  const b = toPoly([[[2, 2], [3, 2], [3, 3], [2, 3], [2, 2]]], 'B CDD')
  assert.deepEqual(polysContaining(0.5, 0.5, [a, b]).map((p) => p.name), ['A CDD'])
  assert.equal(polysContaining(1.5, 1.5, [a, b]).length, 0)
})

test('tileKey groups nearby points', () => {
  assert.equal(tileKey(-80.101, 26.351), tileKey(-80.149, 26.399))
  assert.notEqual(tileKey(-80.101, 26.351), tileKey(-80.151, 26.351))
})

test('ZIP list covers the five counties, each ZIP once', () => {
  assert.equal(new Set(ALL_ZIPS).size, ALL_ZIPS.length)
  assert.deepEqual(
    [...new Set(Object.values(ZIP_COUNTY))].sort(),
    ['Broward', 'Martin', 'Miami-Dade', 'Palm Beach', 'St. Lucie'],
  )
  assert.equal(ZIP_COUNTY['33076'], 'Broward')
  assert.equal(ZIP_COUNTY['34987'], 'St. Lucie')
  assert.equal(ZIP_COUNTY['33458'], 'Palm Beach')
})
