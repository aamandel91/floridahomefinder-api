import { test } from 'node:test'
import assert from 'node:assert/strict'
import { priceSegments } from './repliersPriceSegments.js'

// Fake market: one listing per $1,000 from $1,000 to $30,000,000.
const countIn = (r: { minPrice?: number; maxPrice?: number }) => {
  const lo = Math.max(r.minPrice ?? 0, 1_000)
  const hi = Math.min(r.maxPrice ?? Infinity, 30_000_000)
  return hi < lo ? 0 : Math.floor(hi / 1_000) - Math.ceil(lo / 1_000) + 1
}

test('splits until every range fits the window and covers all prices', async () => {
  const ranges = await priceSegments(async (r) => countIn(r), 9_900)
  assert.ok(ranges.length > 1)
  for (const r of ranges) assert.ok(r.count <= 9_900)
  assert.equal(ranges[0]!.minPrice, undefined)
  assert.equal(ranges[ranges.length - 1]!.maxPrice, undefined)
  for (let i = 1; i < ranges.length; i++) {
    assert.equal(ranges[i]!.minPrice, ranges[i - 1]!.maxPrice)
  }
  const total = ranges.reduce((sum, r) => sum + r.count, 0)
  assert.ok(total >= 30_000 && total < 30_000 + ranges.length)
})

test('one range when the search already fits', async () => {
  const ranges = await priceSegments(async () => 500)
  assert.deepEqual(ranges, [{ count: 500 }])
})
