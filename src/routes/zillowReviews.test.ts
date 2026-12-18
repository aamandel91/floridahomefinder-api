import { test } from 'node:test'
import assert from 'node:assert/strict'

import { toZillowSummary } from './zillowReviews.js'

const lead = {
  AccountIdReviewee: '1',
  RevieweeFullName: 'Andy Mandel',
  RevieweeScreenName: 'AndyMandel',
  RevieweeProfileURL: 'https://www.zillow.com/profile/AndyMandel/',
  AverageReviewRating: '4.98',
  ReviewCount: 154,
}

test('toZillowSummary adds up the team and weights the rating by review count', () => {
  assert.deepEqual(
    toZillowSummary([
      lead,
      { AccountIdReviewee: '2', AverageReviewRating: 5, ReviewCount: 78 },
      { AccountIdReviewee: '3', AverageReviewRating: 4.0, ReviewCount: 8 },
    ]),
    // (4.98*154 + 5*78 + 4*8) / 240 = 4.95 -> 5.0 at one decimal
    { name: 'Andy Mandel', rating: 5, count: 240, url: 'https://www.zillow.com/profile/AndyMandel/' },
  )
})

test('toZillowSummary skips missing members, members with no reviews and repeats', () => {
  const s = toZillowSummary([lead, undefined, { AccountIdReviewee: '9', ReviewCount: 0 }, lead])
  assert.equal(s?.count, 154)
  assert.equal(s?.rating, 5)
})

test('toZillowSummary builds the profile link when Bridge leaves it out', () => {
  assert.equal(
    toZillowSummary([{ RevieweeScreenName: 'AndyMandel', AverageReviewRating: 4.8, ReviewCount: 3 }])?.url,
    'https://www.zillow.com/profile/AndyMandel/',
  )
})

test('toZillowSummary returns null with no lead or no reviews', () => {
  assert.equal(toZillowSummary([]), null)
  assert.equal(toZillowSummary([undefined]), null)
  assert.equal(toZillowSummary([{ AverageReviewRating: 0, ReviewCount: 0 }]), null)
})
