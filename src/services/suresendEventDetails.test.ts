import assert from 'node:assert/strict'

import {
  fallbackEventMessage,
  listingEventMessage,
  listingSummaryFromRepliers,
  mergeListing,
  sureSendProperty,
} from './suresendEventDetails.js'

const raw = {
  mlsNumber: 'A12138455',
  listPrice: 1250000,
  standardStatus: 'Active',
  images: ['IMG-A12138455_1.jpg'],
  address: {
    streetNumber: '720',
    streetName: 'Stanton',
    streetSuffix: 'Dr',
    city: 'Weston',
    state: 'FL',
    zip: '33326',
  },
  details: { numBedrooms: 4, numBathrooms: 3, numBathroomsHalf: 1, sqft: '2400', style: 'Single Family' },
}

const l = listingSummaryFromRepliers(raw)!
assert.equal(l.address, '720 Stanton Dr, Weston, FL 33326')
assert.equal(l.price, 1250000)
assert.equal(l.beds, 4)
assert.equal(l.baths, 3.5)
assert.equal(l.sqft, 2400)
assert.equal(l.imageUrl, 'https://cdn.repliers.io/IMG-A12138455_1.jpg?class=medium')
assert.match(l.url!, /\/listing\/A12138455$/)

// Feed line SureSend shows under "Viewed property".
assert.equal(
  listingEventMessage('property_view', l),
  'Viewed 720 Stanton Dr, Weston, FL 33326 — $1,250,000 · 4 bd · 3.5 ba · 2,400 sq ft · Single Family',
)
assert.equal(listingEventMessage('property_view', { mlsNumber: 'X1' }), 'Viewed MLS X1')
assert.equal(listingEventMessage('property_view', undefined), undefined)

// SureSend property keys: documented names, nothing undefined.
const prop = sureSendProperty(l)
assert.equal(prop['id'], 'A12138455')
assert.equal(prop['listingUrl'], prop['url'])
assert.equal(prop['imageUrl'], l.imageUrl)
assert.equal(prop['zipcode'], '33326')
assert.ok(Object.values(prop).every((v) => v !== undefined))

// Caller-known values win over the lookup; blanks do not.
const merged = mergeListing({ mlsNumber: 'A12138455', price: 1199000, address: '' }, l)
assert.equal(merged.price, 1199000)
assert.equal(merged.address, l.address)
assert.match(mergeListing({ mlsNumber: 'Z9' }, undefined).url!, /\/listing\/Z9$/)

// Home type: style wins, bare "Residential" is never shown.
assert.equal(listingSummaryFromRepliers({ ...raw, details: { style: 'Single Family Residence', propertyType: 'Residential' } })!.propertyType, 'Single Family Home')
assert.equal(listingSummaryFromRepliers({ ...raw, details: { style: ['Condominium'], propertyType: 'Residential' } })!.propertyType, 'Condo')
assert.equal(listingSummaryFromRepliers({ ...raw, details: { propertyType: 'Residential' } })!.propertyType, undefined)
assert.equal(listingSummaryFromRepliers({ ...raw, details: { propertyType: 'Residential Income' } })!.propertyType, 'Residential Income')
assert.equal(mergeListing({ mlsNumber: 'A12138455', propertyType: 'Residential' }, l).propertyType, 'Single Family')

assert.equal(fallbackEventMessage('login', { provider: 'google' }), 'Came back to the site (signed in with google)')
assert.equal(fallbackEventMessage('email_open', { campaign: 'saved-search' }), 'Opened an email: saved-search')
assert.equal(fallbackEventMessage('custom_thing', {}), undefined)

console.log('suresendEventDetails tests passed')
