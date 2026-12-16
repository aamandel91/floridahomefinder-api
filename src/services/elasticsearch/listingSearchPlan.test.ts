import { test } from 'node:test'
import assert from 'node:assert/strict'
import { esSearchPlan } from './listingSearchPlan.js'
import { ElasticsearchListingsService, SEARCH_DOC_VERSION, esDocToListing, typeaheadTokens } from './listings.js'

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

test('More Filters checked against Repliers stay on ES; odd values do not', () => {
  const extra = {
    minSqft: 1500, maxSqft: 3000, minYearBuilt: 1995, maxYearBuilt: 2020,
    minLotSizeSqft: 10000, maxLotSizeSqft: 43560, minGarageSpaces: 2, minParkingSpaces: 2,
    minListDate: '2026-12-09', lastPriceChangeType: 'decrease', minPriceChangeDateTime: '2026-11-16',
    minOpenHouseDate: '2026-12-16', maxOpenHouseDate: '2026-12-23',
    'raw.PoolPrivateYN': 'true', 'raw.WaterfrontYN': 'false',
    'raw.PropertySubType': ['not:Timeshare', 'not:CoOwnership'], zip: 'not:33326',
  }
  assert.ok(esSearchPlan({ ...pageParams, ...extra }))
  assert.equal(esSearchPlan({ ...pageParams, 'raw.PoolPrivateYN': ['true', 'false'] }), null)
  assert.equal(esSearchPlan({ ...pageParams, 'raw.WaterfrontYN': 'Y' }), null)
  assert.equal(esSearchPlan({ ...pageParams, minSqft: 'big' }), null)
  assert.equal(esSearchPlan({ ...pageParams, minListDate: 'soon' }), null)
  assert.equal(esSearchPlan({ ...pageParams, lastPriceChangeType: 'any' }), null)
  assert.equal(esSearchPlan({ ...pageParams, 'raw.PropertySubType': 'contains:Villa' }), null)
  assert.equal(esSearchPlan({ ...pageParams, minBathroomsHalf: 1 }), null)
})

test('lot size reads acres first, then size (Repliers minLotSizeSqft)', () => {
  const svc = new ElasticsearchListingsService({} as never)
  const toDoc = (svc as unknown as { toDoc: (l: unknown, b: number, s: string) => Record<string, unknown> }).toDoc
  const lot = (l: Record<string, unknown>) => toDoc.call(svc, { mlsNumber: 'X', address: {}, map: {}, lot: l }, 175, 's')['lotSqft']
  assert.equal(Math.round(lot({ acres: 0.23, size: 9912 }) as number), 10019)
  assert.equal(lot({ acres: '0', size: '5000' }), 5000)
  assert.equal(lot({}), null)
})

test('price drop = the latest price change, open house dates indexed', () => {
  const svc = new ElasticsearchListingsService({} as never)
  const doc = (svc as unknown as { toDoc: (l: unknown, b: number, s: string) => Record<string, unknown> }).toDoc(
    {
      mlsNumber: 'X', address: {}, map: {},
      listPriceLog: [
        { updatedOn: '2026-12-14T14:57:01Z', type: 'decrease' },
        { updatedOn: '2026-12-01T10:00:00Z', type: 'increase' },
      ],
      openHouse: [{ date: '2026-12-20' }, { date: null }],
      raw: { PoolPrivateYN: 'True', PropertySubType: 'SingleFamilyResidence', BathroomsFull: '2' },
    },
    175,
    's',
  )
  assert.equal(doc['lastPriceChangeType'], 'decrease')
  assert.equal(doc['lastPriceChangeDate'], '2026-12-14T14:57:01Z')
  assert.deepEqual(doc['openHouseDates'], ['2026-12-20'])
  assert.equal(doc['poolPrivate'], 'true')
  assert.equal(doc['propertySubType'], 'singlefamilyresidence')
  assert.equal(doc['fullBaths'], 2)
})

test('exact-bed searches (maxBedsPlus=0) stay on ES', () => {
  assert.ok(esSearchPlan({ ...pageParams, minBeds: 3, maxBeds: 3, maxBedsPlus: 0 }))
})

test("the site's results-list fields stay on ES", () => {
  // web src/configs/defaults/filters.ts listingFields (2026-12-16)
  const fields = 'mlsNumber,status,standardStatus,type,class,listPrice,listDate,lastStatus,soldPrice,soldDate,address,map,images[10],photoCount,openHouse,originalPrice,listPriceLog,estimate,details.yearBuilt,details.alternateURLVideoLink,raw.VirtualTourURLBranded,raw.VirtualTourURLUnbranded,imagesScore,imageInsights.summary.quality.qualitative,details.numBathrooms,details.numBathroomsHalf,details.numBathroomsPlus,raw.BathroomsFull,details.numBedrooms,details.numBedroomsPlus,details.propertyType,details.sqft,details.style,lot,daysOnMarket,boardId,updatedOn,timestamps,office,agents,permissions,raw.DelayedMarketingYN,raw.InternetEntireListingDisplayYN,raw.InternetAddressDisplayYN,raw.InternetAutomatedValuationDisplayYN,raw.ListingTerms'
  assert.ok(esSearchPlan({ ...pageParams, fields }))
  assert.equal(esSearchPlan({ ...pageParams, fields: 'mlsNumber,imageInsights' }), null)
  assert.equal(esSearchPlan({ ...pageParams, fields: 'mlsNumber,imageInsights.images' }), null)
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
      imageInsights: {
        images: [{ image: 'a.jpg' }],
        summary: { quality: { score: 4, qualitative: { overall: 'excellent' } } },
      },
    },
    177,
    'x-slug',
  )
  assert.equal(doc['internetDisplay'], 'N')
  assert.equal(doc['docVersion'], SEARCH_DOC_VERSION)
  assert.deepEqual(doc['raw'], { InternetEntireListingDisplayYN: 'N', ListingTerms: 'Cash' })

  const listing = esDocToListing({ ...doc, location: { lat: 26.1, lon: -80.4 }, displayPublic: null })!
  assert.deepEqual(listing['map'], { latitude: 26.1, longitude: -80.4 })
  assert.deepEqual(listing['openHouse'], [{ date: '2026-12-20' }])
  assert.equal(listing['originalPrice'], 500000)
  // Only the quality labels the card's condition tag reads.
  assert.deepEqual(listing['imageInsights'], { summary: { quality: { qualitative: { overall: 'excellent' } } } })
  for (const key of ['slug', 'location', 'docVersion', 'internetDisplay', 'syncedAt', 'displayPublic']) {
    assert.equal(key in listing, false, key)
  }
})

test('search-bar words', () => {
  // Street types and "FL" are skipped: no indexed field holds them as typed.
  assert.deepEqual(typeaheadTokens('5115 NW 125th Ave, #4'), ['5115', 'nw', '125th', '4'])
  assert.deepEqual(typeaheadTokens('123 Main St. Boca Raton FL 33432'), ['123', 'main', 'boca', 'raton', '33432'])
})
