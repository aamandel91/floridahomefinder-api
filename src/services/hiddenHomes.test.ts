import assert from 'node:assert/strict'
import { test } from 'node:test'

import { hiddenHomeNudges } from './hiddenHomes.js'
import type { AutoSearchFilters } from './autoSearchProfile.js'

const base: AutoSearchFilters = { listingStatus: 'active', city: ['Boca Raton'], minPrice: 400000, maxPrice: 700000 }

test('price: a home near the top lowers the max 10%, two steps at most', () => {
  const one = hiddenHomeNudges(base, [{ mlsNumber: 'A', reason: 'price', price: 690000 }])
  assert.equal(one.filters.maxPrice, 625000)
  assert.equal(one.reasons.length, 1)
  // A cheap home hidden for price doesn't move it.
  assert.equal(hiddenHomeNudges(base, [{ mlsNumber: 'A', reason: 'price', price: 450000 }]).filters.maxPrice, 700000)
  const many = hiddenHomeNudges(base, ['A', 'B', 'C', 'D'].map((m) => ({ mlsNumber: m, reason: 'price' as const, price: 2_000_000 })))
  assert.ok(many.filters.maxPrice! >= 550000 && many.filters.maxPrice! < 625000)
  // Never at or below the min.
  const tight = hiddenHomeNudges({ ...base, minPrice: 650000 }, [{ mlsNumber: 'A', reason: 'price', price: 700000 }])
  assert.equal(tight.filters.maxPrice, 700000)
})

test('size: min square feet goes just above the biggest home hidden for size', () => {
  const r = hiddenHomeNudges(base, [
    { mlsNumber: 'A', reason: 'size', sqft: 1450 },
    { mlsNumber: 'B', reason: 'size', sqft: 1820 },
  ])
  assert.equal(r.filters['minSqft'], 1900)
})

test('location: 3 hidden in one community drops it, never the last one', () => {
  const f = { ...base, neighborhood: ['Boca Pointe', 'Woodfield'] }
  const three = ['A', 'B', 'C'].map((m) => ({ mlsNumber: m, reason: 'location' as const, neighborhood: 'boca pointe' }))
  assert.deepEqual(hiddenHomeNudges(f, three).filters.neighborhood, ['Woodfield'])
  assert.deepEqual(hiddenHomeNudges(f, three.slice(0, 2)).filters.neighborhood, ['Boca Pointe', 'Woodfield'])
  assert.deepEqual(hiddenHomeNudges({ ...base, neighborhood: ['Boca Pointe'] }, three).filters.neighborhood, ['Boca Pointe'])
})

test('condition, fees, other and no reason only hide the home', () => {
  const r = hiddenHomeNudges(base, [
    { mlsNumber: 'A', reason: 'condition', price: 700000 },
    { mlsNumber: 'B', reason: 'fees' },
    { mlsNumber: 'C' },
  ])
  assert.deepEqual(r.filters, base)
  assert.deepEqual(r.reasons, [])
})
