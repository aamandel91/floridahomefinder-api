import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { publicBuyerCount, savedSearchFitsHome } from './areaBuyers.js'

const home = { zip: '33496', city: 'Boca Raton', lat: 26.42, long: -80.17, price: 1_000_000 }
// [lng, lat] square around the home
const square = [[-80.2, 26.4], [-80.1, 26.4], [-80.1, 26.45], [-80.2, 26.45], [-80.2, 26.4]]

describe('savedSearchFitsHome', () => {
  it('matches by city (case-insensitive) or zip', () => {
    assert.ok(savedSearchFitsHome({ filters: { city: ['boca raton'] }, polygons: [] }, home))
    assert.ok(savedSearchFitsHome({ filters: { zip: '33496' }, polygons: [] }, home))
    assert.ok(!savedSearchFitsHome({ filters: { city: ['Parkland'] }, polygons: [] }, home))
  })

  it('matches a drawn polygon around the home, unless an exclude zone covers it', () => {
    assert.ok(savedSearchFitsHome({ filters: {}, polygons: [{ type: 'include', coords: square }] }, home))
    assert.ok(!savedSearchFitsHome({
      filters: {},
      polygons: [{ type: 'include', coords: square }, { type: 'exclude', coords: square }],
    }, home))
  })

  it('never counts whole-market searches or rentals', () => {
    assert.ok(!savedSearchFitsHome({ filters: { minPrice: 500_000 }, polygons: [] }, home))
    assert.ok(!savedSearchFitsHome({ filters: { city: 'Boca Raton', listingStatus: 'rent' }, polygons: [] }, home))
  })

  it('needs the price range to overlap the value ±5%', () => {
    const area = { city: 'Boca Raton' }
    assert.ok(savedSearchFitsHome({ filters: { ...area, maxPrice: 960_000 }, polygons: [] }, home))
    assert.ok(!savedSearchFitsHome({ filters: { ...area, maxPrice: 900_000 }, polygons: [] }, home))
    assert.ok(savedSearchFitsHome({ filters: { ...area, minPrice: '1,040,000' }, polygons: [] }, home))
    assert.ok(!savedSearchFitsHome({ filters: { ...area, minPrice: 1_200_000 }, polygons: [] }, home))
    assert.ok(savedSearchFitsHome({ filters: area, polygons: [] }, home)) // open-ended
  })
})

describe('publicBuyerCount', () => {
  it('hides counts under 3', () => {
    assert.equal(publicBuyerCount(0), null)
    assert.equal(publicBuyerCount(2), null)
    assert.equal(publicBuyerCount(3), 3)
  })
})
