import assert from 'node:assert/strict'

import { buildSearchActivity } from './searchActivity.js'

const a = buildSearchActivity({
  email: 'lead@example.com',
  label: 'Weston, 3+ beds, $500K–$900K',
  filters: {
    type: 'search',
    url: '/search/map?city=Weston',
    location: 'Weston',
    cities: ['Weston'],
    zips: ['33326'],
    minPrice: 500000,
    maxPrice: 900000,
    minBeds: 3,
    minBaths: 2,
    propertyType: ['Single Family'],
    resultCount: 142,
  },
})
assert.equal(a.eventType, 'property_search')
assert.equal(a.message, 'Searched Weston, 3+ beds, $500K–$900K (142 homes)')
assert.match(String(a.pageUrl), /\/search\/map\?city=Weston$/)
assert.deepEqual(a.propertySearch?.['code'], ['33326'])
assert.equal(a.propertySearch?.['city'], 'Weston')
assert.equal(a.propertySearch?.['minPrice'], 500000)
assert.equal(a.propertySearch?.['minBedrooms'], 3)
assert.equal(a.propertySearch?.['minBathrooms'], 2)
assert.equal(a.propertySearch?.['type'], 'Single Family')
assert.equal(a.propertySearch?.['searchUrl'], a.pageUrl)

// Old clients send only url + location.
const b = buildSearchActivity({ email: 'x@example.com', filters: { type: 'search', url: '/search/map' } })
assert.equal(b.message, 'Searched South Florida')
assert.equal(b.propertySearch?.['minPrice'], undefined)

console.log('searchActivity tests passed')
