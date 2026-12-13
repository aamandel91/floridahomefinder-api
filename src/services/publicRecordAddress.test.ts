import { test } from 'node:test'
import assert from 'node:assert/strict'

import { toAddressSuggestion } from './publicRecordAddress.js'

test('maps a county record to the address-suggestion shape', () => {
  const s = toAddressSuggestion({
    locationId: 'PRD1',
    name: '1713 NW 93RD TER',
    address: { city: 'CORAL SPRINGS', state: 'FL', zip: '33071', streetAddress: '1713 NW 93RD TER' },
    map: { latitude: '26.252038', longitude: '-80.250323' },
  })
  assert.ok(s)
  assert.equal(s.streetNumber, '1713')
  assert.equal(s.streetDirection, 'NW')
  assert.equal(s.city, 'Coral Springs')
  assert.equal(s.zip, '33071')
  assert.equal(s.publicRecordId, 'PRD1')
  assert.equal(s.lat, 26.252038)
  assert.equal(s.streetName, '93rd')
  assert.equal(s.streetSuffix, 'TER')
  assert.equal(s.fullAddress, '1713 NW 93rd Ter, Coral Springs, FL 33071')
})

test('keeps the unit from "APT" in the street line', () => {
  const s = toAddressSuggestion({
    name: '2225 SW 15TH ST APT 223',
    address: { city: 'DEERFIELD BEACH', state: 'FL', zip: '33442', streetAddress: '2225 SW 15TH ST APT 223' },
  })
  assert.ok(s)
  assert.equal(s.unitNumber, '223')
  assert.equal(s.fullAddress, '2225 SW 15th St #223, Deerfield Beach, FL 33442')
})

test('drops rows without a street or city', () => {
  assert.equal(toAddressSuggestion({ name: '', address: { city: 'X' } }), null)
  assert.equal(toAddressSuggestion({ name: '1 Main St', address: {} }), null)
})

test('keeps a direction word that is part of the street name', () => {
  const s = toAddressSuggestion({
    name: '2233 SE WEST BLACKWELL DR',
    address: { city: 'PORT SAINT LUCIE', state: 'FL', zip: '34952', streetAddress: '2233 SE WEST BLACKWELL DR' },
  })
  assert.ok(s)
  assert.equal(s.streetDirection, 'SE')
  assert.equal(s.streetName, 'West Blackwell')
  assert.equal(s.city, 'Port St Lucie')
})
