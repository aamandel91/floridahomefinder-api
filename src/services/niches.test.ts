import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { buildSubTypeFilters, allSubTypes } from '../config/subTypes.js'
import { DEFAULT_MIN_LISTINGS, mergeNiches } from './niches.js'

describe('mergeNiches', () => {
  it('returns the built-in niches when nothing is saved', () => {
    const niches = mergeNiches(allSubTypes, [])
    assert.deepEqual(
      niches.map((n) => n.slug),
      allSubTypes.map((d) => d.slug),
    )
    assert.ok(niches.every((n) => n.enabled && n.builtIn && !n.customized))
    assert.ok(niches.every((n) => n.minListings === DEFAULT_MIN_LISTINGS))
  })

  it('replaces a built-in niche in place and appends custom ones', () => {
    const niches = mergeNiches(allSubTypes, [
      { slug: 'boat-docks', label: 'Homes with Boat Docks', filterType: 'residential', search: 'boat dock', enabled: true, minListings: 3 },
      { slug: 'pool-homes', label: 'Homes with Pools', filterType: 'residential', params: { 'raw.PoolPrivateYN': 'true' }, enabled: false, minListings: 10 },
    ] as never)
    const pool = niches.find((n) => n.slug === 'pool-homes')!
    assert.equal(niches.indexOf(pool), allSubTypes.findIndex((d) => d.slug === 'pool-homes'))
    assert.equal(pool.label, 'Homes with Pools')
    assert.equal(pool.enabled, false)
    assert.equal(pool.minListings, 10)
    assert.equal(pool.customized, true)
    const last = niches[niches.length - 1]
    assert.equal(last.slug, 'boat-docks')
    assert.equal(last.builtIn, false)
  })
})

describe('built-in niche filters', () => {
  const filtersFor = (slug: string) =>
    buildSubTypeFilters(allSubTypes.find((d) => d.slug === slug)!)

  it('uses the MLS private-pool flag, not swimmingPool=Y (which matches nothing)', () => {
    const f = filtersFor('pool-homes')
    assert.equal(f['raw.PoolPrivateYN'], 'true')
    assert.equal(f['swimmingPool'], undefined)
  })

  it('uses MLS fields instead of remarks search for 55+, gated and new construction', () => {
    assert.equal(filtersFor('55-plus')['raw.SeniorCommunityYN'], 'true')
    assert.equal(filtersFor('gated-communities')['raw.CommunityFeatures'], 'contains:Gated')
    assert.equal(filtersFor('new-construction')['raw.NewConstructionYN'], 'true')
    for (const slug of ['55-plus', 'gated-communities', 'new-construction']) {
      assert.equal(filtersFor(slug)['search'], undefined, slug)
    }
  })

  it('keeps type=sale so leases never count toward sale niches', () => {
    assert.equal(filtersFor('foreclosures')['type'], 'sale')
    assert.deepEqual(filtersFor('foreclosures')['raw.SpecialListingConditions'], [
      'contains:RealEstateOwned',
      'contains:InForeclosure',
      'contains:ShortSale',
    ])
  })
})
