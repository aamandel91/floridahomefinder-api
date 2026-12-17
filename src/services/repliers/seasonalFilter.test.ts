import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { applySeasonalFilter, SEASONAL_BRANCHES } from './seasonalFilter.js'

describe('applySeasonalFilter', () => {
  it('leaves params alone without seasonal', () => {
    const p: Record<string, any> = { city: ['Boca Raton'] }
    applySeasonalFilter(p)
    assert.deepEqual(p, { city: ['Boca Raton'] })
  })

  it('turns seasonal=true into a lease search with 12 month branches + remarks', () => {
    const p: Record<string, any> = { seasonal: 'true', city: ['Boca Raton'], type: 'sale' }
    applySeasonalFilter(p)
    assert.equal(p.type, 'lease')
    assert.equal('seasonal' in p, false)
    assert.equal(p.body.queries.length, 14)
    assert.deepEqual(p.body.queries[0], {
      'raw.CustomProperty_CustomFields_RentalInformationJanuary': 'Seasonal',
    })
    assert.deepEqual(p.body.queries[12], { search: 'seasonal', searchFields: 'details.description' })
  })

  it('multiplies with existing query branches', () => {
    const p: Record<string, any> = {
      seasonal: true,
      body: { queries: [{ amenities: ['Pool'] }, { amenities: ['Gym'] }], imageSearchItems: [] },
    }
    applySeasonalFilter(p)
    assert.equal(p.body.queries.length, 2 * SEASONAL_BRANCHES.length)
    assert.deepEqual(p.body.queries[0].amenities, ['Pool'])
    assert.deepEqual(p.body.imageSearchItems, [])
  })

  it("keeps the caller's remarks keywords instead of replacing them", () => {
    const p: Record<string, any> = {
      seasonal: true,
      body: { queries: [{ search: 'ocean view', searchFields: 'details.description' }] },
    }
    applySeasonalFilter(p)
    assert.equal(p.body.queries.length, SEASONAL_BRANCHES.length - 1)
    assert.ok(p.body.queries.every((q: Record<string, unknown>) => q.search === 'ocean view'))
  })

  it('drops seasonal=false', () => {
    const p: Record<string, any> = { seasonal: 'false', type: 'lease' }
    applySeasonalFilter(p)
    assert.deepEqual(p, { type: 'lease' })
  })
})
