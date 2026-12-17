import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  describeMlsCriteria,
  MLS_PROPERTY_TYPES,
  MLS_SUBTYPES,
  mirrorSiteFilters,
  mlsCriteriaToParams,
  sanitizeMlsCriteria,
} from './mlsCriteria.js'
import { isExcludedPropertyType } from '../config/excludedPropertyTypes.js'

test('defaults: Active + Coming Soon sale, timeshares left out', () => {
  const p = mlsCriteriaToParams({})
  assert.deepEqual(p['type'], ['sale'])
  assert.deepEqual(p['standardStatus'], ['Active', 'Coming Soon'])
  assert.deepEqual(p['raw.PropertySubType'], ['not:Timeshare', 'not:CoOwnership', 'not:BoatSlip', 'not:DeededParking'])
  assert.equal(p['operator'], undefined)
})

test('Matrix-style search maps to MLS fields', () => {
  const p = mlsCriteriaToParams({
    statuses: ['Active', 'Active Under Contract'],
    propertyType: 'Residential',
    subTypes: ['Condominium', 'Townhouse'],
    cities: ['Boca Raton'],
    mlsAreas: ['4260'],
    subdivisions: ['Boca West'],
    price: { min: 400000, max: 900000 },
    beds: { min: 2 },
    fullBaths: { min: 2 },
    lotAcres: { min: 0.25 },
    flags: { waterfront: 'Y', membership: 'N', senior: 'N' },
    features: {
      view: { values: ['Ocean', 'Intercoastal'], mode: 'or' },
      interiorFeatures: { values: ['Elevator', 'WalkInClosets'], mode: 'and' },
      unitDescription: { values: ['Garden Apartment'], mode: 'not' },
    },
    keywords: 'boat dock',
  })
  assert.deepEqual(p['standardStatus'], ['Active', 'Active Under Contract'])
  assert.equal(p['raw.PropertyType'], 'Residential')
  assert.deepEqual(p['raw.PropertySubType'], ['Condominium', 'Townhouse'])
  assert.deepEqual(p['city'], ['Boca Raton'])
  assert.deepEqual(p['raw.MLSAreaMajor'], ['4260'])
  assert.deepEqual(p['raw.SubdivisionName'], ['contains:Boca West'])
  assert.equal(p['minPrice'], 400000)
  assert.equal(p['maxPrice'], 900000)
  assert.equal(p['minBeds'], 2)
  assert.equal(p['minBaths'], 2)
  assert.equal(p['minLotSizeSqft'], 10890)
  assert.equal(p['raw.WaterfrontYN'], 'true')
  assert.equal(p['raw.CustomProperty_MembershipRequiredYN'], 'False')
  assert.equal(p['raw.SeniorCommunityYN'], 'false')
  assert.deepEqual(p['raw.View'], ['contains:Ocean', 'contains:Intercoastal'])
  assert.deepEqual(p['raw.InteriorFeatures'], ['contains:Elevator', 'contains:WalkInClosets'])
  assert.deepEqual(p['raw.CustomProperty_UnitLocation'], ['notContains:Garden Apartment'])
  // Or groups need no operator; And groups do; a single Not needs none.
  assert.deepEqual(p['operator'], ['and:raw.InteriorFeatures'])
  assert.equal(p['search'], 'boat dock')
  assert.equal(p['searchFields'], 'description')
})

test('lease types search leases; Not subtypes exclude', () => {
  const p = mlsCriteriaToParams({ propertyType: 'ResidentialLease', subTypes: ['Apartment'], subTypeMode: 'not' })
  assert.deepEqual(p['type'], ['lease'])
  assert.deepEqual(p['raw.PropertySubType'], ['not:Apartment', 'not:Timeshare', 'not:CoOwnership', 'not:BoatSlip', 'not:DeededParking'])
})

test('raw whole-number ranges use exclusions or exact values', () => {
  const min = mlsCriteriaToParams({ unitFloor: { min: 3 } })
  assert.deepEqual(min['raw.EntryLevel'], ['not:0', 'not:1', 'not:2', 'not:null'])
  const both = mlsCriteriaToParams({ stories: { min: 1, max: 2 } })
  assert.deepEqual(both['raw.StoriesTotal'], ['1', '2'])
})

test('sanitize drops unknown fields, bad tokens and operator text', () => {
  const c = sanitizeMlsCriteria({
    statuses: ['Active', 'Closed'],
    propertyType: 'Bogus',
    subTypes: ['Condominium', 'Timeshare'],
    zips: ['33432', 'abc'],
    mlsAreas: ['4260', 'x'],
    cities: ['Boca Raton', 'contains:evil|x'],
    features: { view: { values: ['Ocean', 'NotAToken'], mode: 'weird' }, nope: { values: ['x'] } },
    flags: { waterfront: 'Y', pool: 'Y' },
    price: { min: 900000, max: 400000 },
    extra: 1,
  })
  assert.deepEqual(c.statuses, ['Active'])
  assert.equal(c.propertyType, undefined)
  assert.deepEqual(c.subTypes, ['Condominium'])
  assert.deepEqual(c.zips, ['33432'])
  assert.deepEqual(c.mlsAreas, ['4260'])
  assert.deepEqual(c.cities, ['Boca Raton', 'contains evil x'])
  assert.deepEqual(c.features, { view: { values: ['Ocean'], mode: 'and' } })
  assert.deepEqual(c.flags, { waterfront: 'Y' })
  assert.deepEqual(c.price, { min: 400000, max: 900000 })
  assert.equal((c as Record<string, unknown>)['extra'], undefined)
})

test('summary reads like the Matrix criteria', () => {
  const lines = describeMlsCriteria({
    propertyType: 'Residential',
    subTypes: ['SingleFamilyResidence'],
    cities: ['Parkland'],
    price: { min: 800000, max: 1500000 },
    beds: { min: 4 },
    flags: { privatePool: 'Y' },
    features: { lotFeatures: { values: ['CornerLot', 'CulDeSac'], mode: 'or' } },
  })
  assert.deepEqual(lines, [
    'Active, Coming Soon',
    'Residential: Single Family',
    'Parkland',
    '$800K–$1.5M',
    '4+ beds',
    'Private Pool: Yes',
    'Lot Features: Corner Lot or Cul-De-Sac',
  ])
})

test('mirror filters keep the account page readable', () => {
  const f = mirrorSiteFilters({ cities: ['Parkland'], price: { max: 900000 }, beds: { min: 3 }, flags: { privatePool: 'Y' } })
  assert.deepEqual(f, { listingStatus: 'active', city: ['Parkland'], maxPrice: 900000, minBeds: 3, pool: 'Y' })
})

test('exclude cities and zips', () => {
  const c = sanitizeMlsCriteria({
    counties: ['Palm Beach'],
    excludeCities: ['Lake Worth Beach'],
    excludeZips: ['33460', 'bad'],
  })
  assert.deepEqual(c.excludeZips, ['33460'])
  const p = mlsCriteriaToParams(c)
  assert.deepEqual(p['city'], ['not:Lake Worth Beach'])
  assert.deepEqual(p['zip'], ['not:33460'])
  assert.ok(describeMlsCriteria(c).some((l) => l.includes('not Lake Worth Beach')))
  // With an include list, an excluded city is just dropped from it.
  const q = mlsCriteriaToParams({ cities: ['Boca Raton', 'Delray Beach'], excludeCities: ['Delray Beach'] })
  assert.deepEqual(q['city'], ['Boca Raton'])
})

test('map areas: include minus exclude becomes the Repliers map', () => {
  const square = (x: number, y: number, d: number): [number, number][] => [
    [x, y], [x + d, y], [x + d, y + d], [x, y + d], [x, y],
  ]
  const c = sanitizeMlsCriteria({
    areas: [
      { type: 'include', coords: square(-80.2, 26.3, 0.1), name: '  Near the office ' },
      { type: 'exclude', coords: square(-80.17, 26.33, 0.02), name: 'Not Mizner' },
      { type: 'include', coords: [[1, 2]] },
      { type: 'other', coords: square(0, 0, 'x' as unknown as number) },
    ],
  })
  assert.equal(c.areas?.length, 2)
  assert.equal(c.areas?.[0]?.name, 'Near the office')
  const p = mlsCriteriaToParams(c)
  const map = JSON.parse(String(p['map']))
  assert.ok(Array.isArray(map) && map.length > 1, 'hole is triangulated into a MultiPolygon')
  assert.ok(describeMlsCriteria(c).includes('Near the office'))
  assert.ok(describeMlsCriteria(c).includes('Not Mizner'))
})

test('map areas: everything excluded matches nothing', () => {
  const sq: [number, number][] = [[-80.2, 26.3], [-80.1, 26.3], [-80.1, 26.4], [-80.2, 26.4], [-80.2, 26.3]]
  const p = mlsCriteriaToParams({ areas: [{ type: 'include', coords: sq }, { type: 'exclude', coords: sq }] })
  assert.equal(p['map'], undefined)
  assert.deepEqual(p['mlsNumber'], ['NO-AREA-LEFT'])
})

test('quality rows: known values only, sent as Repliers params, summarized', () => {
  const c = sanitizeMlsCriteria({
    quality: {
      overallQuality: ['excellent', 'above average', 'bogus'],
      kitchenQuality: 'excellent',
      madeUpQuality: ['excellent'],
      bathroomQuality: [],
    },
  })
  assert.deepEqual(c.quality, {
    overallQuality: ['excellent', 'above average'],
    kitchenQuality: ['excellent'],
  })
  const p = mlsCriteriaToParams(c)
  assert.deepEqual(p['overallQuality'], ['excellent', 'above average'])
  assert.deepEqual(p['kitchenQuality'], ['excellent'])
  assert.equal(p['madeUpQuality'], undefined)
  const text = describeMlsCriteria(c)
  assert.ok(text.includes('Overall quality: Excellent or Good'))
  assert.ok(text.includes('Kitchen quality: Excellent'))
  assert.deepEqual(mirrorSiteFilters(c)['kitchenQuality'], ['excellent'])
})

test('agent widget offers no commercial property types or subtypes', () => {
  const labels = [...MLS_PROPERTY_TYPES.map((t) => t.label), ...MLS_SUBTYPES.map((s) => s.label)]
  for (const t of MLS_PROPERTY_TYPES) assert.equal(isExcludedPropertyType(t.label), false, t.label)
  for (const bad of ['Commercial', 'Business', 'Office', 'Retail', 'Industrial', 'Warehouse', 'Hotel', 'Mixed Use', 'Special Purpose']) {
    assert.ok(!labels.some((l) => l.includes(bad)), bad)
  }
})
