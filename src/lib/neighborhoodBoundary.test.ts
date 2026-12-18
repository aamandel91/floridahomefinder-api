import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { boundaryMapParam, cleanBoundary } from './neighborhoodBoundary.js'

const square: [number, number][] = [
  [-80.25, 26.32],
  [-80.24, 26.32],
  [-80.24, 26.33],
  [-80.25, 26.33],
]

describe('cleanBoundary', () => {
  it('closes an open outline and keeps only the first ring', () => {
    const b = cleanBoundary([square, [[-80, 26], [-80.1, 26], [-80.1, 26.1]]])
    assert.deepEqual(b, [[...square, square[0]]])
  })

  it('keeps a closed outline closed once, drops repeated points, rounds', () => {
    const b = cleanBoundary([[[-80.2500001, 26.32], [-80.25, 26.32], ...square.slice(1), square[0]]])
    assert.deepEqual(b, [[...square, square[0]]])
  })

  it('refuses too few points, points outside Florida and junk', () => {
    assert.equal(cleanBoundary([[[-80.25, 26.32], [-80.24, 26.32], [-80.25, 26.32]]]), null)
    assert.equal(cleanBoundary([[[-118.2, 34.0], ...square.slice(1)]]), null)
    assert.equal(cleanBoundary([[[26.32, -80.25], ...square.slice(1)]]), null)
    assert.equal(cleanBoundary('nope'), null)
    assert.equal(cleanBoundary([[['a', 'b'], ...square.slice(1)]]), null)
  })

  it('makes the Repliers map filter', () => {
    const b = cleanBoundary([square])!
    assert.deepEqual(JSON.parse(boundaryMapParam(b)), b)
  })
})
