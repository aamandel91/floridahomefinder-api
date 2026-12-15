import assert from 'node:assert/strict'

import { describeCriteria } from './savedSearchSummary.js'

const f = { minBeds: 3, listingStatus: 'active' }
assert.equal(describeCriteria(f), '3+ bed homes')
assert.equal(
  describeCriteria(f, [{ type: 'include' }]),
  '3+ bed homes in your map area',
)
assert.equal(
  describeCriteria(f, [
    { type: 'include', name: 'Near Mom' },
    { type: 'include', name: 'Lake Ida' },
    { type: 'exclude', name: 'Lake Worth Beach' },
  ]),
  '3+ bed homes in Near Mom and Lake Ida (not Lake Worth Beach)',
)
assert.equal(
  describeCriteria({ ...f, city: ['Boca Raton'] }, [{ type: 'include', name: '3 mi around 123 Main St' }]),
  '3+ bed homes in Boca Raton and 3 mi around 123 Main St',
)
console.log('savedSearchSummary tests passed')
