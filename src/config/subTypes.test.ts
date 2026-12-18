import { test } from 'node:test'
import assert from 'node:assert/strict'

import { allSubTypes, buildSubTypeFilters, usesPhotoScores } from './subTypes.js'

const bySlug = (slug: string) => allSubTypes.find((s) => s.slug === slug)!

test('photo-score niches send Repliers quality filters', () => {
  assert.deepEqual(buildSubTypeFilters(bySlug('move-in-ready-homes')), {
    type: 'sale',
    overallQuality: ['excellent', 'above average'],
  })
  assert.deepEqual(buildSubTypeFilters(bySlug('updated-kitchens')), {
    type: 'sale',
    kitchenQuality: 'excellent',
  })
  assert.deepEqual(buildSubTypeFilters(bySlug('fixer-upper-homes')), {
    type: 'sale',
    overallQuality: ['poor', 'below average'],
    propertyType: 'not:Land',
  })
})

test('usesPhotoScores spots quality params, including admin-saved niches', () => {
  assert.equal(usesPhotoScores(bySlug('move-in-ready-homes')), true)
  assert.equal(usesPhotoScores(bySlug('pool-homes')), false)
  assert.equal(usesPhotoScores({ slug: 'x', label: 'X', filterType: 'residential', params: { minQuality: '5' } }), true)
  assert.equal(usesPhotoScores({ slug: 'y', label: 'Y', filterType: 'condo' }), false)
})

test('"Condos for sale" niches count condos only unless admin picks home types', () => {
  const condo = ['Condominium', 'Apartment', 'Stock Cooperative']
  assert.deepEqual(buildSubTypeFilters(bySlug('pet-friendly-condos')).style, condo)
  assert.equal(buildSubTypeFilters(bySlug('pool-homes')).style, undefined)
  assert.deepEqual(
    buildSubTypeFilters({ slug: 'x', label: 'X', filterType: 'condo', style: ['Townhouse'] }).style,
    ['Townhouse'],
  )
})

test('Lots & Land is every MLS Land listing for sale, and No HOA matches More Filters', () => {
  assert.deepEqual(buildSubTypeFilters(bySlug('land')), { type: 'sale', propertyType: 'Land' })
  assert.deepEqual(buildSubTypeFilters(bySlug('no-hoa')), { type: 'sale', maxMaintenanceFee: '0' })
})

test('FHA and VA Approved are every non-condo home type; Fixer-Upper leaves out lots (Andy, 2026-12-18)', () => {
  const nonCondo = ['Single Family Residence', 'Townhouse', 'Villa', 'Multi Family', 'Duplex', 'Triplex', 'Quadruplex']
  assert.deepEqual(buildSubTypeFilters(bySlug('fha-approved')), {
    type: 'sale',
    style: nonCondo,
    'raw.ListingTerms': 'contains:FHA',
  })
  assert.deepEqual(buildSubTypeFilters(bySlug('va-approved')), {
    type: 'sale',
    style: nonCondo,
    'raw.ListingTerms': 'contains:VaLoan',
  })
  assert.equal(buildSubTypeFilters(bySlug('fixer-upper-homes')).propertyType, 'not:Land')
})
