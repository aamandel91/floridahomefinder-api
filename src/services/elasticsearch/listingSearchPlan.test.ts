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

// Exactly what More Filters sends (web moreFilters.guard snapshot, 2026-12-16).
test('More Filters raw fields and Max HOA run on ES once docs carry them', () => {
  const plan = esSearchPlan({
    ...pageParams,
    'raw.InteriorFeatures': 'contains:,Bar',
    'raw.SeniorCommunityYN': 'true',
    'raw.EntryLevel': ['1', '2', '3'],
    'raw.Furnished': ['Furnished', 'Partially', 'Negotiable'],
    'raw.CustomProperty_Restrictions': ['contains:NoLease', 'notContains:NoLease1stYearOwned', 'notContains:NoLease2ndYearOwned'],
    operator: 'and:raw.CustomProperty_Restrictions',
    maxMaintenanceFee: 300,
  })
  assert.ok(plan)
  assert.equal(plan.minDocVersion, 5)
  assert.equal(plan.filters['raw.InteriorFeatures'], 'contains:,Bar')
  assert.equal(plan.filters['maxMaintenanceFee'], 300)
  // Plain searches keep the card-field readiness (no minDocVersion).
  assert.equal(esSearchPlan(pageParams)!.minDocVersion, undefined)
})

test('raw values ES cannot match the Repliers way go to Repliers', () => {
  assert.equal(esSearchPlan({ ...pageParams, 'raw.EntryLevel': 'gte:3' }), null)
  assert.equal(esSearchPlan({ ...pageParams, 'raw.InteriorFeatures': 'notContains:Bar' }), null)
  assert.equal(esSearchPlan({ ...pageParams, 'raw.Basement': 'contains:Full' }), null)
  assert.equal(esSearchPlan({ ...pageParams, operator: 'and:raw.Basement', 'raw.Basement': 'Full' }), null)
  assert.equal(esSearchPlan({ ...pageParams, operator: 'and:raw.InteriorFeatures' }), null)
  assert.equal(esSearchPlan({ ...pageParams, maxMaintenanceFee: 'cheap' }), null)
  assert.equal(esSearchPlan({ ...pageParams, amenities: ['Barbecue'] }), null)
})

test('raw filters and HOA cap build Repliers-equivalent ES clauses', () => {
  const svc = new ElasticsearchListingsService({} as never)
  const build = (f: Record<string, unknown>) =>
    JSON.stringify((svc as unknown as { buildHistogramQuery: (f: Record<string, unknown>, c: string[]) => object }).buildHistogramQuery(f, []))
  const contains = build({ 'raw.Appliances': 'contains:,Washer' })
  assert.match(contains, /"wildcard":\{"rawq\.Appliances":\{"value":"\*,Washer\*","case_insensitive":true\}\}/)
  const furnished = build({ 'raw.Furnished': ['Furnished', 'Partially'] })
  assert.match(furnished, /"should":\[\{"term":\{"rawq\.Furnished"/)
  const noLease = build({
    'raw.CustomProperty_Restrictions': ['contains:NoLease', 'notContains:NoLease1stYearOwned'],
    operator: 'and:raw.CustomProperty_Restrictions',
  })
  assert.match(noLease, /"must_not":\[.*"\*NoLease1stYearOwned\*"/)
  const floors = build({ 'raw.StoriesTotal': ['not:0', 'not:1', 'not:null'] })
  assert.match(floors, /"exists":\{"field":"rawq\.StoriesTotal"\}/)
  assert.match(floors, /"must_not":\[.*"rawq\.StoriesTotal":\{"value":"0"/)
  assert.match(build({ maxMaintenanceFee: 0 }), /"must_not":\[.*"rawq\.AssociationYN":\{"value":"true"/)
  assert.match(build({ maxMaintenanceFee: 300 }), /"range":\{"hoaMonthly":\{"lte":300\}\}/)
})

test('doc keeps raw filter strings and a monthly HOA fee, hidden from listings', () => {
  const svc = new ElasticsearchListingsService({} as never)
  const doc = (svc as unknown as { toDoc: (l: unknown, b: number, s: string) => Record<string, unknown> }).toDoc(
    {
      mlsNumber: 'X', address: {}, map: {},
      raw: { InteriorFeatures: 'BreakfastBar,WalkInClosets', AssociationFee: '795', AssociationFeeFrequency: 'Quarterly', AssociationYN: 'True' },
    },
    177,
    's',
  )
  assert.deepEqual(doc['rawq'], { InteriorFeatures: 'BreakfastBar,WalkInClosets', AssociationYN: 'True' })
  assert.equal(doc['hoaFeeNum'], 795)
  assert.equal(doc['hoaMonthly'], 265)
  const listing = esDocToListing(doc)!
  for (const key of ['rawq', 'hoaFeeNum', 'hoaMonthly']) assert.equal(key in listing, false, key)
})

test('board-parity searches run on ES once docs carry the other board\'s fields (docVersion 6)', async () => {
  const { applyBoardFieldParity } = await import('../repliers/boardFieldParity.js')
  const parity = (extra: Record<string, unknown>) => {
    const p: Record<string, unknown> = { ...pageParams, ...extra }
    applyBoardFieldParity(p)
    return esSearchPlan(p)
  }
  const stories = parity({ 'raw.StoriesTotal': '1' })
  assert.ok(stories)
  assert.equal(stories.minDocVersion, 6)
  assert.deepEqual(stories.filters['queries'], [{ 'raw.StoriesTotal': '1' }, { 'raw.Stories': '1' }])
  assert.ok(parity({ 'raw.CommunityFeatures': 'contains:Clubhouse' }))
  assert.ok(parity({ minParkingSpaces: 2 }))
  assert.ok(parity({ 'raw.PoolPrivateYN': 'false' }))
  assert.ok(parity({ 'raw.AssociationYN': 'false' }))
  // Branches with fields the copy doesn't keep stay on Repliers.
  assert.equal(parity({ amenities: ['Gated'] }), null)
  assert.equal(parity({ 'raw.AssociationYN': 'true' }), null)

  const svc = new ElasticsearchListingsService({} as never)
  const q = JSON.stringify(
    (svc as unknown as { buildHistogramQuery: (f: Record<string, unknown>, c: string[]) => object }).buildHistogramQuery(
      stories.filters,
      [],
    ),
  )
  assert.ok(q.includes('{"bool":{"should":[{"bool":{"filter":[{"bool":{"should":[{"term":{"rawq.StoriesTotal"'))
  assert.ok(q.includes('{"term":{"rawq.Stories":{"value":"1"'))
  const pool = JSON.stringify(
    (svc as unknown as { buildHistogramQuery: (f: Record<string, unknown>, c: string[]) => object }).buildHistogramQuery(
      parity({ 'raw.PoolPrivateYN': 'false' })!.filters,
      [],
    ),
  )
  assert.ok(pool.includes('{"term":{"poolPrivate":"true"}}'))
})
