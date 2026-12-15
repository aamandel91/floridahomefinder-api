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
  })
})

test('usesPhotoScores spots quality params, including admin-saved niches', () => {
  assert.equal(usesPhotoScores(bySlug('move-in-ready-homes')), true)
  assert.equal(usesPhotoScores(bySlug('pool-homes')), false)
  assert.equal(usesPhotoScores({ slug: 'x', label: 'X', filterType: 'residential', params: { minQuality: '5' } }), true)
  assert.equal(usesPhotoScores({ slug: 'y', label: 'Y', filterType: 'condo' }), false)
})
