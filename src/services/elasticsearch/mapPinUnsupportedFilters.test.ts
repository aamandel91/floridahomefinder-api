import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mapPinUnsupportedReason } from './mapPinUnsupportedFilters.js'

test('allows geo + city filters the pin index supports', () => {
  assert.equal(
    mapPinUnsupportedReason({
      city: ['Parkland'],
      map: '[[[0,0],[1,0],[1,1],[0,1],[0,0]]]',
      minPrice: 100000,
      status: 'A',
    }),
    null
  )
})

test('rejects keywords (search / searchFields)', () => {
  assert.equal(
    mapPinUnsupportedReason({ search: 'golf', searchFields: 'details.description' }),
    'search'
  )
  assert.equal(
    mapPinUnsupportedReason({ searchFields: 'details.description' }),
    'searchFields'
  )
})

test('rejects waterfront and any raw.* filter', () => {
  assert.equal(mapPinUnsupportedReason({ waterfront: 'Y' }), 'waterfront')
  assert.equal(
    mapPinUnsupportedReason({ 'raw.WaterfrontYN': 'true' }),
    'raw.WaterfrontYN'
  )
  assert.equal(
    mapPinUnsupportedReason({ 'raw.PoolPrivateYN': 'true' }),
    'raw.PoolPrivateYN'
  )
  assert.equal(
    mapPinUnsupportedReason({ 'raw.ListingTerms': ['contains:FHA'] }),
    'raw.ListingTerms'
  )
})

test('ignores empty raw.* / waterfront values', () => {
  assert.equal(mapPinUnsupportedReason({ waterfront: '' }), null)
  assert.equal(mapPinUnsupportedReason({ 'raw.WaterfrontYN': null }), null)
  assert.equal(mapPinUnsupportedReason({ 'raw.View': [] }), null)
})

test('rejects More Filters fields the pin docs cannot filter on', () => {
  for (const [key, value] of [
    ['minSqft', 2000],
    ['minLotSizeSqft', 43560],
    ['minYearBuilt', 2020],
    ['minGarageSpaces', 2],
    ['minParkingSpaces', 3],
    ['maxMaintenanceFee', 0],
    ['minListDate', '2026-12-07'],
    ['lastPriceChangeType', 'decrease'],
    ['minOpenHouseDate', '2026-12-14'],
    ['minSoldDate', '2024-12-14'],
  ] as const) {
    assert.equal(mapPinUnsupportedReason({ [key]: value }), key)
  }
})
