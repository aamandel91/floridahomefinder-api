import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildPushMatcher, inPushHours } from './pushMatch.js'

const home = {
  listPrice: 700000,
  address: { city: 'Boca Raton', zip: '33433', neighborhood: 'Boca West' },
  details: { numBedrooms: 3, numBathrooms: 2, propertyType: 'Single Family Residence', style: 'Single Family', sqft: 2100, waterfront: 'Y' },
  map: { latitude: 26.35, longitude: -80.2 },
}

test('matches city, price, beds and type', () => {
  const m = buildPushMatcher({ listingStatus: 'active', listingType: 'residential', city: ['Boca Raton'], minPrice: 600000, maxPrice: 800000, minBeds: 3, sortBy: 'createdOnDesc' })!
  assert.equal(m(home), true)
  assert.equal(m({ ...home, listPrice: 900000 }), false)
  assert.equal(m({ ...home, address: { city: 'Delray Beach' } }), false)
})

test('ignores defaults and empty values', () => {
  const m = buildPushMatcher({ listingType: 'allListings', minBeds: 0, daysOnMarket: 'any', minYearBuilt: null, priceReduced: false })!
  assert.equal(m(home), true)
})

test('skips searches it cannot check', () => {
  assert.equal(buildPushMatcher({ swimmingPool: ['Y'] }), null)
  assert.equal(buildPushMatcher({ listingStatus: 'rent' }), null)
})

test('polygons include and exclude', () => {
  const square = [[-80.3, 26.3], [-80.1, 26.3], [-80.1, 26.4], [-80.3, 26.4], [-80.3, 26.3]]
  assert.equal(buildPushMatcher({}, [{ type: 'include', coords: square }])!(home), true)
  assert.equal(buildPushMatcher({}, [{ type: 'exclude', coords: square }])!(home), false)
})

test('push hours are 7 AM to 10 PM Eastern', () => {
  assert.equal(inPushHours(new Date('2026-12-13T12:00:00Z')), true) // 7 AM EST
  assert.equal(inPushHours(new Date('2026-12-14T03:30:00Z')), false) // 10:30 PM EST
})
