import { test } from 'node:test'
import assert from 'node:assert/strict'
import { esSearchPlan } from './listingSearchPlan.js'
import { ElasticsearchListingsService, esDocToListing, typeaheadTokens } from './listings.js'

// What the search page sends for "all homes for sale" (web processParams).
const pageParams = {
  sortBy: 'createdOnDesc',
  type: 'sale',
  standardStatus: ['Active', 'Coming Soon'],
  class: ['condo', 'residential'],
  style: ['not:Timeshare', 'not:Cabana', 'not:Co-Ownership'],
  boardId: [175, 177],
  displayInternetEntireListing: 'Y',
  map: '[[[-80.5,26.0],[-80.3,26.0],[-80.3,26.2],[-80.5,26.2],[-80.5,26.0]]]',
  pageNum: 2,
  resultsPerPage: 24,
  listings: true,
  fields: 'mlsNumber,address,images[10],openHouse,raw.ListingTerms,raw.DelayedMarketingYN',
}

test('plain filter search is answered by ES, active only, paged', () => {
  const plan = esSearchPlan(pageParams)
  assert.ok(plan)
  assert.equal(plan.filters['status'], 'A')
  assert.equal(plan.from, 24)
  assert.equal(plan.size, 24)
  assert.deepEqual(Object.keys(plan.sort[0]!), ['listingEntryDate'])
})

test('unknown filters, unstored fields and other sorts go to Repliers', () => {
  assert.equal(esSearchPlan({ ...pageParams, 'raw.WaterfrontYN': 'Y' }), null)
  assert.equal(esSearchPlan({ ...pageParams, minSqft: 1500 }), null)
  assert.equal(esSearchPlan({ ...pageParams, search: 'golf' }), null)
  assert.equal(esSearchPlan({ ...pageParams, fields: 'mlsNumber,rooms' }), null)
  assert.equal(esSearchPlan({ ...pageParams, fields: 'mlsNumber,history' }), null)
  assert.equal(esSearchPlan({ ...pageParams, fields: 'mlsNumber,raw.View' }), null)
  assert.equal(esSearchPlan({ ...pageParams, sortBy: 'sqftDesc' }), null)
  assert.equal(esSearchPlan({ ...pageParams, status: ['A', 'U'] }), null)
  assert.equal(esSearchPlan({ ...pageParams, class: ['land'] }), null)
  assert.equal(esSearchPlan({ ...pageParams, aggregates: 'address.city' }), null)
  assert.equal(esSearchPlan({ ...pageParams, mapOperator: 'AND' }), null)
})

test('two map rings without OR go to Repliers; with OR they stay on ES', () => {
  const ring = '[[-80.5,26.0],[-80.3,26.0],[-80.3,26.2],[-80.5,26.0]]'
  const twoRings = `[${ring},${ring}]`
  assert.equal(esSearchPlan({ ...pageParams, map: twoRings }), null)
  assert.ok(esSearchPlan({ ...pageParams, map: twoRings, mapOperator: 'OR' }))
})

test('exact-bed searches (maxBedsPlus=0) stay on ES', () => {
  assert.ok(esSearchPlan({ ...pageParams, minBeds: 3, maxBeds: 3, maxBedsPlus: 0 }))
})

test('count-only and capped page size', () => {
  assert.equal(esSearchPlan({ ...pageParams, listings: false })!.size, 0)
  assert.equal(esSearchPlan({ ...pageParams, resultsPerPage: 500 })!.size, 100)
})

test('ES doc reads back as a Repliers listing with card fields', () => {
  const svc = new ElasticsearchListingsService({} as never)
  const doc = (svc as unknown as {
    toDoc: (l: unknown, b: number, s: string) => Record<string, unknown>
  }).toDoc(
    {
      mlsNumber: 'X1',
      status: 'A',
      address: { city: 'Weston' },
      map: { latitude: '26.1', longitude: '-80.4' },
      openHouse: [{ date: '2026-12-20' }],
      originalPrice: '500000',
      updatedOn: '2026-12-15T10:00:00Z',
      timestamps: { listingEntryDate: '2026-12-01T00:00:00Z' },
      raw: { InternetEntireListingDisplayYN: 'N', View: 'Golf', ListingTerms: 'Cash' },
    },
    177,
    'x-slug',
  )
  assert.equal(doc['internetDisplay'], 'N')
  assert.equal(doc['docVersion'], 2)
  assert.deepEqual(doc['raw'], { InternetEntireListingDisplayYN: 'N', ListingTerms: 'Cash' })

  const listing = esDocToListing({ ...doc, location: { lat: 26.1, lon: -80.4 }, displayPublic: null })!
  assert.deepEqual(listing['map'], { latitude: 26.1, longitude: -80.4 })
  assert.deepEqual(listing['openHouse'], [{ date: '2026-12-20' }])
  assert.equal(listing['originalPrice'], 500000)
  for (const key of ['slug', 'location', 'docVersion', 'internetDisplay', 'syncedAt', 'displayPublic']) {
    assert.equal(key in listing, false, key)
  }
})

test('search-bar words', () => {
  // Street types and "FL" are skipped: no indexed field holds them as typed.
  assert.deepEqual(typeaheadTokens('5115 NW 125th Ave, #4'), ['5115', 'nw', '125th', '4'])
  assert.deepEqual(typeaheadTokens('123 Main St. Boca Raton FL 33432'), ['123', 'main', 'boca', 'raton', '33432'])
})
