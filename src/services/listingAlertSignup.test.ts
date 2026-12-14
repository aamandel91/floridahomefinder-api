import { test } from 'node:test'
import assert from 'node:assert/strict'

import { listingAlertFilters } from './listingAlertSignup.js'

test('homes like this one: city, price within 20%, same type', () => {
  const out = listingAlertFilters({
    listPrice: 900_000,
    address: { city: 'Boca Raton' },
    details: { style: 'Townhouse' },
  })
  assert.ok(out)
  assert.equal(out.name, 'New homes in Boca Raton like the one you saved')
  assert.deepEqual(out.filters['city'], ['Boca Raton'])
  assert.deepEqual(out.filters['style'], ['Townhouse'])
  assert.ok((out.filters['minPrice'] as number) <= 720_000)
  assert.ok((out.filters['maxPrice'] as number) >= 1_080_000)
})

test('no city means no search; unknown style is left out', () => {
  assert.equal(listingAlertFilters({ listPrice: 500_000, address: {} }), null)
  const out = listingAlertFilters({ address: { city: 'Delray Beach' }, details: { style: 'Other' } })
  assert.deepEqual(out?.filters, { listingStatus: 'active', city: ['Delray Beach'] })
})
