/**
 * Saved search alerts must run the site's exact search. The parity file is
 * shared with floridahomefinder-web (src/providers/SaveSearchProvider/
 * savedSearchParity.json), where `expected` is what the SITE builds. Never
 * edit `expected` here by hand: regenerate it in the web repo and copy it.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { siteFiltersToSearch } from './siteSearchFilters.js'

const NOW = new Date('2026-12-17T12:00:00Z')

const sortKeys = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    const items = value.map(sortKeys)
    return items.every((i) => typeof i !== 'object') ? [...items].sort() : items
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, v]) => [k, sortKeys(v)]),
    )
  }
  return value
}

const cases = JSON.parse(
  readFileSync(new URL('./siteSearchFilters.parity.json', import.meta.url), 'utf8'),
) as Array<{ name: string; filters: Record<string, unknown>; expected: unknown }>

for (const c of cases) {
  test(`alert search = site search: ${c.name}`, () => {
    assert.deepEqual(sortKeys(siteFiltersToSearch(c.filters, NOW)), c.expected)
  })
}

test('a saved open house window that has passed rolls forward', () => {
  const { filters } = siteFiltersToSearch(
    { listingStatus: 'active', openHouses: true, minOpenHouseDate: '2026-12-05', maxOpenHouseDate: '2026-12-06' },
    NOW,
  )
  assert.equal(filters['minOpenHouseDate'], '2026-12-17')
  assert.equal(filters['maxOpenHouseDate'], '2026-12-18')
})

test('auto-search shorthand keys map to the MLS flags', () => {
  const { filters } = siteFiltersToSearch({ pool: 'Y', senior55: 'N', golf: 'Y', gated: 'Y' }, NOW)
  assert.equal(filters['raw.PoolPrivateYN'], 'true')
  assert.equal(filters['raw.SeniorCommunityYN'], 'false')
  assert.deepEqual(filters['amenities'], ['Golf Course'])
  assert.equal(filters['raw.CommunityFeatures'], 'contains:Gated')
  assert.equal(filters['pool'], undefined)
})

test('sold alerts are closed sales only, never expired or withdrawn', () => {
  const { filters } = siteFiltersToSearch({ listingStatus: 'sold' }, NOW)
  assert.equal(filters['standardStatus'], 'Closed')
  assert.equal(filters['status'], undefined)
})
