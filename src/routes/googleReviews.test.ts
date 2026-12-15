import { test } from 'node:test'
import assert from 'node:assert/strict'

import { toSummary } from './googleReviews.js'

test('toSummary picks the Mandel Team place and keeps 4+ star reviews with text', () => {
  const s = toSummary([
    { displayName: { text: 'Other Realty' }, rating: 3, userRatingCount: 10 },
    {
      displayName: { text: 'The Mandel Team - Andy Mandel Realtor' },
      rating: 4.9,
      userRatingCount: 182,
      googleMapsUri: 'https://maps.google.com/?cid=1',
      reviews: [
        { rating: 5, originalText: { text: ' Great team ' }, authorAttribution: { displayName: 'Pat' }, relativePublishTimeDescription: 'a week ago' },
        { rating: 2, text: { text: 'Meh' } },
        { rating: 5 },
      ],
    },
  ])
  assert.deepEqual(s, {
    name: 'The Mandel Team - Andy Mandel Realtor',
    rating: 4.9,
    count: 182,
    url: 'https://maps.google.com/?cid=1',
    reviews: [{ author: 'Pat', rating: 5, text: 'Great team', when: 'a week ago' }],
  })
})

test('toSummary returns null when the place or its rating is missing', () => {
  assert.equal(toSummary(undefined), null)
  assert.equal(toSummary([{ displayName: { text: 'The Mandel Team' } }]), null)
})
