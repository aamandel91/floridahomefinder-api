import { test } from 'node:test'
import assert from 'node:assert/strict'

import { toZillowSummary } from './zillowReviews.js'

test('toZillowSummary reads rating, count and profile link from the Bridge reviewee', () => {
  assert.deepEqual(
    toZillowSummary(
      [
        {
          AccountIdReviewee: 'X1',
          RevieweeFullName: 'Andy Mandel',
          RevieweeProfileURL: 'https://www.zillow.com/profile/AndyMandel/',
          AverageReviewRating: '4.96',
          ReviewCount: 212,
        },
      ],
      'AndyMandel',
    ),
    { name: 'Andy Mandel', rating: 5, count: 212, url: 'https://www.zillow.com/profile/AndyMandel/' },
  )
})

test('toZillowSummary builds the profile link when Bridge leaves it out', () => {
  assert.equal(
    toZillowSummary([{ AverageReviewRating: 4.8, ReviewCount: 3 }], 'AndyMandel')?.url,
    'https://www.zillow.com/profile/AndyMandel/',
  )
})

test('toZillowSummary returns null with no reviewee or no reviews', () => {
  assert.equal(toZillowSummary(undefined, 'AndyMandel'), null)
  assert.equal(toZillowSummary([], 'AndyMandel'), null)
  assert.equal(toZillowSummary([{ AverageReviewRating: 0, ReviewCount: 0 }], 'AndyMandel'), null)
})
