import { test } from 'node:test'
import assert from 'node:assert/strict'
import { leadSiteFromPerson } from './leadSite.js'

test('Country Club registration page makes a Country Club lead', () => {
  assert.equal(
    leadSiteFromPerson({
      customFields: { website_registration_page: 'https://www.floridacountryclubhomes.com/login?next=%2F' },
    }),
    'countryclub',
  )
})

test('registration page wins over landing page and source', () => {
  assert.equal(
    leadSiteFromPerson({
      source: 'Website: floridacountryclubhomes.com',
      customFields: {
        website_registration_page: 'https://floridahomefinder.com/register',
        landing_page: 'https://www.floridacountryclubhomes.com/',
      },
    }),
    'floridahomefinder',
  )
})

test('falls back to landing page, then source', () => {
  assert.equal(leadSiteFromPerson({ customFields: { landing_page: 'https://floridacountryclubhomes.com/club/x' } }), 'countryclub')
  assert.equal(leadSiteFromPerson({ source: 'Website: floridacountryclubhomes.com' }), 'countryclub')
})

test('anything else is FloridaHomeFinder', () => {
  assert.equal(leadSiteFromPerson({}), 'floridahomefinder')
  assert.equal(leadSiteFromPerson({ source: 'Zillow', customFields: { landing_page: '' } }), 'floridahomefinder')
})
