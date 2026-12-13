import { test } from 'node:test'
import assert from 'node:assert/strict'

import { sellerSignals, sellerSignalsNote } from './sellerSignals.js'

const now = new Date('2026-12-13T00:00:00Z')

test('owner-occupied long-time owner with high equity', () => {
  const s = sellerSignals(
    { name: '1713 NW 93RD TER', zip: '33071' },
    {
      mailerAddress: '1713 NW 93RD TER',
      mailingZip5: '33071',
      ownershipStartDate: '20000113',
      purchaseSaleDate: '20000203',
      purchasePrice: '165000',
      marketValue: '545100',
      equityCurrEstimatedBal: '461780',
      ltvCurrEstComb: '28.7554',
      lenderName: 'HSBC MORTGAGE CORPORATION USA',
      foreclosureStatus: null,
    },
    now
  )
  assert.equal(s.absentee, false)
  assert.equal(s.yearsOwned, 26)
  assert.equal(s.purchaseYear, 2000)
  assert.equal(s.score, 5)
  const note = sellerSignalsNote(s, '1713 NW 93rd Ter')
  assert.match(note, /Owner-occupied/)
  assert.match(note, /Bought for \$165,000 in 2000/)
  assert.match(note, /Seller score: 5\/10/)
})

test('absentee trust owner in foreclosure', () => {
  const s = sellerSignals(
    { name: '10 MAIN ST', zip: '33433' },
    {
      ownerFullName: 'SMITH FAMILY TRUST',
      mailerAddress: '99 ELM AVE',
      mailingZip5: '10001',
      ownershipStartDate: '2022-05-01',
      foreclosureStatus: 'NOTICE OF DEFAULT',
    },
    now
  )
  assert.equal(s.absentee, true)
  assert.equal(s.ownerIsEntity, true)
  assert.equal(s.score, 5)
})

test('no record means no signals', () => {
  const s = sellerSignals({ name: '10 MAIN ST' }, null, now)
  assert.equal(s.absentee, null)
  assert.equal(s.yearsOwned, null)
  assert.equal(s.score, 0)
})
