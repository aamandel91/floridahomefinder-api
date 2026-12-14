import assert from 'node:assert/strict'
import { test } from 'node:test'

import { toE164 } from './sms.js'
import { buildTourText } from './tourRequestText.js'

test('buildTourText has who, which home, when, contact and link', () => {
  const text = buildTourText(
    {
      firstName: 'Dana',
      lastName: 'Lee',
      email: 'dana@x.com',
      phone: '(954) 555-0101',
      formType: 'tour_request',
      propertyAddress: '612 NE 2nd St, Pompano Beach, FL 33060',
      mlsNumber: 'A12137713',
      customFields: { preferred_tour_date: '2026-12-19', preferred_tour_time: 'Morning' },
    },
    'https://www.floridahomefinder.com/',
  )
  assert.equal(
    text,
    'Tour request: Dana Lee wants to see 612 NE 2nd St, Pompano Beach, FL 33060 (MLS A12137713) on Sat, Dec 19 Morning.\n' +
      '(954) 555-0101 · dana@x.com\n' +
      'https://www.floridahomefinder.com/listing/A12137713',
  )
})

test('buildTourText without a name or date still reads', () => {
  const text = buildTourText({ email: 'x@y.com', mlsNumber: 'B1' }, 'https://site.com')
  assert.equal(text, 'Tour request: A lead wants to see MLS B1.\nx@y.com\nhttps://site.com/listing/B1')
})

test('toE164 handles US formats and rejects junk', () => {
  assert.equal(toE164('(954) 280-5673'), '+19542805673')
  assert.equal(toE164('+1 954 280 5673'), '+19542805673')
  assert.equal(toE164('12345'), null)
  assert.equal(toE164(null), null)
})
