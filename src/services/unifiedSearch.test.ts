import { test } from 'node:test'
import assert from 'node:assert/strict'

// config.ts asserts these exist at import time.
process.env['MAPBOX_ACCESS_TOKEN'] ||= 'test'
process.env['REPLIERS_API_KEY'] ||= 'test'
process.env['JWT_PRIVATE_KEY'] ||= 'test'
process.env['JWT_PUBLIC_KEY'] ||= 'test'
process.env['MONGODB_URI'] = ''
process.env['APP_TENANT'] ||= 'floridahomefinder'
const { isServedCounty } = await import('./unifiedSearch.js')

const place = (county: string | null, lat = 26.25, lng = -80.25) => ({
  geometry: { location: { lat, lng } },
  address_components: county
    ? [{ long_name: county, short_name: county, types: ['administrative_area_level_2', 'political'] }]
    : []
})

test('isServedCounty keeps the five FHF counties', () => {
  for (const c of ['Miami-Dade County', 'Broward County', 'Palm Beach County', 'Martin County', 'St. Lucie County']) {
    assert.equal(isServedCounty(place(c)), true, c)
  }
})

test('isServedCounty drops other Florida counties', () => {
  assert.equal(isServedCounty(place('Pinellas County', 27.74, -82.75)), false)
  assert.equal(isServedCounty(place('Flagler County', 29.65, -81.21)), false)
  assert.equal(isServedCounty(place('Indian River County', 27.64, -80.4)), false)
  assert.equal(isServedCounty(place('Collier County', 26.14, -81.79)), false)
})

test('isServedCounty falls back to the South Florida box without a county', () => {
  assert.equal(isServedCounty(place(null, 26.25, -80.25)), true)
  assert.equal(isServedCounty(place(null, 27.74, -82.75)), false)
})
