import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  mergeHoaResults,
  mergeSorted,
  mergeTree,
  sortComparator,
} from './hoaFeeMerge.js'

const L = (mls: string, listPrice: number) => ({ mlsNumber: mls, listPrice })

test('counts add up and pages follow the merged total', () => {
  const merged = mergeHoaResults(
    { count: 15964, listings: [] },
    { count: 6756, listings: [] },
    { page: 1, size: 20 },
  )
  assert.equal(merged.count, 22720)
  assert.equal(merged.numPages, 1136)
})

test('listings interleave by the requested sort', () => {
  const merged = mergeHoaResults(
    { count: 3, listings: [L('a', 900), L('b', 500), L('c', 100)] },
    { count: 2, listings: [L('x', 700), L('y', 300)] },
    { page: 1, size: 4, sortBy: 'listPriceDesc' },
  )
  assert.deepEqual(merged.listings?.map((l) => l.mlsNumber), ['a', 'x', 'b', 'y'])
  const page2 = mergeHoaResults(
    { count: 3, listings: [L('a', 900), L('b', 500), L('c', 100)] },
    { count: 2, listings: [L('x', 700), L('y', 300)] },
    { page: 2, size: 2, sortBy: 'listPriceDesc' },
  )
  assert.deepEqual(page2.listings?.map((l) => l.mlsNumber), ['b', 'y'])
})

test('unknown sorts interleave and keep each half in order', () => {
  assert.equal(sortComparator('qualityDesc'), null)
  assert.deepEqual(
    mergeSorted([L('a', 1), L('b', 2)], [L('x', 3)], null).map((l) => l.mlsNumber),
    ['a', 'x', 'b'],
  )
})

test('missing sort values go last', () => {
  const cmp = sortComparator('listPriceAsc')!
  const out = mergeSorted([L('a', 100), { mlsNumber: 'n' }], [L('x', 200)], cmp)
  assert.deepEqual(out.map((l) => l.mlsNumber), ['a', 'x', 'n'])
})

test('aggregates sum buckets and statistics keep min and max', () => {
  assert.deepEqual(
    mergeTree(
      { 'details.style': { Condo: 3, Villa: 1 }, map: { clusters: [1] } },
      { 'details.style': { Condo: 2, House: 4 }, map: { clusters: [2] } },
    ),
    { 'details.style': { Condo: 5, Villa: 1, House: 4 }, map: { clusters: [1, 2] } },
  )
  assert.deepEqual(
    mergeTree({ listPrice: { min: 5, max: 10 } }, { listPrice: { min: 2, max: 8 } }),
    { listPrice: { min: 2, max: 10 } },
  )
})
