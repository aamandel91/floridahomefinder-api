import assert from 'node:assert/strict'
import test from 'node:test'

import {
  hasFinancingFilter,
  rewriteZeroResultRawFilters,
} from './zeroResultRawFilters.js'

test('rewrites main-floor gte:1 to a populated bedroom count', () => {
  const filters = rewriteZeroResultRawFilters({
    'raw.MainLevelBedrooms': 'gte:1',
  })
  assert.deepEqual(filters['raw.MainLevelBedrooms'], ['not:0', 'not:null'])
})

test('leaves an already-working main-floor query alone', () => {
  const filters = rewriteZeroResultRawFilters({
    'raw.MainLevelBedrooms': ['not:0', 'not:null'],
  })
  assert.deepEqual(filters['raw.MainLevelBedrooms'], ['not:0', 'not:null'])
})

test('rewrites StoriesTotal and EntryLevel gte: into populated minimums', () => {
  const filters = rewriteZeroResultRawFilters({
    'raw.StoriesTotal': 'gte:3',
    'raw.EntryLevel': 'gte:3',
  })
  assert.deepEqual(filters['raw.StoriesTotal'], ['not:0', 'not:1', 'not:2', 'not:null'])
  assert.deepEqual(filters['raw.EntryLevel'], ['not:0', 'not:1', 'not:2', 'not:null'])
})

test('moves FHA and VA Loan onto ListingTerms', () => {
  const filters = rewriteZeroResultRawFilters({
    'raw.FinancingTerms': ['contains:FHA', 'contains:VA Loan'],
  })
  assert.equal(filters['raw.FinancingTerms'], undefined)
  assert.deepEqual(filters['raw.ListingTerms'], [
    'contains:FHA',
    'contains:VaLoan',
  ])
})

test('rewrites minBaths into a full-bathroom minimum and floors halves', () => {
  const three = rewriteZeroResultRawFilters({ minBaths: 3, city: 'Parkland' })
  assert.equal(three.minBaths, undefined)
  assert.deepEqual(three['raw.BathroomsFull'], ['not:0', 'not:1', 'not:2', 'not:null'])
  assert.equal(three.city, 'Parkland')

  const half = rewriteZeroResultRawFilters({ minBaths: 2.5 })
  assert.equal(half.minBaths, undefined)
  assert.deepEqual(half['raw.BathroomsFull'], ['not:0', 'not:1', 'not:null'])

  const one = rewriteZeroResultRawFilters({ minBaths: 1, minBathroomsHalf: 1 })
  assert.deepEqual(one['raw.BathroomsFull'], ['not:0', 'not:null'])
  assert.equal(one.minBathroomsHalf, 1)
})

test('rewrites waterfront=Y/N onto the partitioning RESO flag (SR-08)', () => {
  const yes = rewriteZeroResultRawFilters({ waterfront: 'Y', city: 'Parkland' })
  assert.equal(yes.waterfront, undefined)
  assert.equal(yes['raw.WaterfrontYN'], 'true')

  const no = rewriteZeroResultRawFilters({ waterfront: 'N' })
  assert.equal(no.waterfront, undefined)
  assert.equal(no['raw.WaterfrontYN'], 'false')

  const explicit = rewriteZeroResultRawFilters({
    waterfront: 'Y',
    'raw.WaterfrontYN': 'false',
  })
  assert.equal(explicit['raw.WaterfrontYN'], 'false')
})

test('rewrites every No Leasing shape to contains:NoLease minus 1st/2nd year, ANDed (SR-02)', () => {
  const expected = {
    'raw.CustomProperty_Restrictions': [
      'contains:NoLease',
      'notContains:NoLease1stYearOwned',
      'notContains:NoLease2ndYearOwned',
    ],
    operator: 'and:raw.CustomProperty_Restrictions',
  }
  const once = rewriteZeroResultRawFilters({
    'raw.CustomProperty_Restrictions': 'NoLease',
  })
  assert.deepEqual(once, expected)
  assert.deepEqual(
    rewriteZeroResultRawFilters({
      'raw.CustomProperty_Restrictions': 'contains:NoLease',
    }),
    expected,
  )
  assert.deepEqual(
    rewriteZeroResultRawFilters({
      'raw.CustomProperty_Restrictions': [
        'contains:NoLease',
        'notContains:NoLease1stYearOwned',
      ],
      operator: 'and:raw.CustomProperty_Restrictions',
    }),
    expected,
  )
  assert.deepEqual(rewriteZeroResultRawFilters(once), once)

  const allowed = rewriteZeroResultRawFilters({
    'raw.CustomProperty_Restrictions': 'contains:OkToLease',
  })
  assert.equal(allowed['raw.CustomProperty_Restrictions'], 'contains:OkToLease')
  assert.equal((allowed as Record<string, unknown>).operator, undefined)
})

test('keeps cash-only as an exact ListingTerms value', () => {
  const filters = rewriteZeroResultRawFilters({
    'raw.FinancingTerms': 'contains:Cash Only',
  })
  assert.deepEqual(filters['raw.ListingTerms'], ['Cash'])
  assert.equal(hasFinancingFilter(filters), true)
  assert.equal(hasFinancingFilter({ city: 'Parkland' }), false)
})
