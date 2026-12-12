import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { isValidVisitorId, keepActiveInOrder, rankCoViewed } from './alsoViewed.js'

describe('rankCoViewed', () => {
  const rows = [
    { visitorId: 'v1', mlsNumber: 'A' },
    { visitorId: 'v2', mlsNumber: 'A' },
    { visitorId: 'v3', mlsNumber: 'A' },
    { visitorId: 'v1', mlsNumber: 'B' },
    { visitorId: 'v2', mlsNumber: 'B' },
    { visitorId: 'v1', mlsNumber: 'C' }, // one visitor only: hidden
    { visitorId: 'v1', mlsNumber: 'X' }, // the subject itself
    { visitorId: 'v2', mlsNumber: 'X' },
  ]
  it('ranks by distinct visitors and needs 2+', () => {
    assert.deepEqual(rankCoViewed(rows, 'X'), ['A', 'B'])
  })
  it('counts a visitor once per home', () => {
    const dup = [...rows, { visitorId: 'v1', mlsNumber: 'C' }]
    assert.deepEqual(rankCoViewed(dup, 'X'), ['A', 'B'])
  })
})

describe('keepActiveInOrder', () => {
  it('drops pending, sold and rentals and keeps co-view order', () => {
    const out = keepActiveInOrder(
      ['B', 'A', 'C', 'D', 'E'],
      [
        { mlsNumber: 'A', status: 'A', lastStatus: 'New', type: 'Sale' },
        { mlsNumber: 'B', status: 'A', lastStatus: 'Pc', type: 'Sale' },
        { mlsNumber: 'C', status: 'U', lastStatus: 'Sld', type: 'Sale' },
        { mlsNumber: 'D', status: 'A', lastStatus: 'New', type: 'Lease' },
        { mlsNumber: 'E', status: 'A', lastStatus: 'Pc', type: 'Sale' },
      ],
    )
    assert.deepEqual(out.map((l) => l.mlsNumber), ['A'])
  })
})

describe('isValidVisitorId', () => {
  it('accepts uuids and rejects junk', () => {
    assert.ok(isValidVisitorId('3f1c2b9e-8d4a-4c1e-9b2f-0a1b2c3d4e5f'))
    assert.ok(!isValidVisitorId('short'))
    assert.ok(!isValidVisitorId({ $ne: null }))
    assert.ok(!isValidVisitorId('a'.repeat(65)))
  })
})
