import { test } from 'node:test'
import assert from 'node:assert/strict'

import { describeChange, detectChange, savedHomesSubject, type CurrentListing } from './savedHomeChanges.js'

const home = (over: Partial<CurrentListing>): CurrentListing => ({
  mlsNumber: 'A1',
  addressLine: '12 Palm Way',
  cityLine: 'Boca Raton, FL',
  standardStatus: 'Active',
  listPrice: 900_000,
  ...over,
})

test('price drop is measured from the price at save, then from the last alert', () => {
  assert.deepEqual(detectChange({ mlsNumber: 'A1', price: 925_000 }, home({ listPrice: 900_000 })), {
    kind: 'price_drop',
    from: 925_000,
    to: 900_000,
  })
  assert.equal(detectChange({ mlsNumber: 'A1', price: 925_000, alertPrice: 900_000 }, home({ listPrice: 900_000 })), null)
})

test('price increase and unchanged price send nothing', () => {
  assert.equal(detectChange({ mlsNumber: 'A1', price: 850_000 }, home({ listPrice: 900_000 })), null)
  assert.equal(detectChange({ mlsNumber: 'A1', price: 900_000 }, home({})), null)
})

test('status changes: under contract, sold, back on market', () => {
  assert.deepEqual(detectChange({ mlsNumber: 'A1', price: 900_000 }, home({ standardStatus: 'Pending' })), { kind: 'under_contract' })
  assert.deepEqual(
    detectChange({ mlsNumber: 'A1', price: 900_000 }, home({ standardStatus: 'Active Under Contract' })),
    { kind: 'under_contract' },
  )
  assert.equal(detectChange({ mlsNumber: 'A1', alertStatus: 'Pending' }, home({ standardStatus: 'Active Under Contract' })), null)
  assert.deepEqual(
    detectChange({ mlsNumber: 'A1', alertStatus: 'Pending' }, home({ standardStatus: 'Closed', soldPrice: 880_000 })),
    { kind: 'sold', soldPrice: 880_000 },
  )
  assert.deepEqual(
    detectChange({ mlsNumber: 'A1', alertStatus: 'Pending', alertPrice: 900_000 }, home({ listPrice: 890_000 })),
    { kind: 'back_on_market', price: 890_000 },
  )
  assert.equal(detectChange({ mlsNumber: 'A1', alertStatus: 'Closed' }, home({ standardStatus: 'Closed' })), null)
  assert.equal(detectChange({ mlsNumber: 'A1', price: 900_000 }, home({ standardStatus: 'Withdrawn' })), null)
})

test('email wording', () => {
  assert.equal(describeChange({ kind: 'price_drop', from: 925_000, to: 900_000 }), 'Price dropped $25,000 to $900,000')
  assert.equal(describeChange({ kind: 'sold' }), 'Sold')
  assert.equal(
    savedHomesSubject([{ change: { kind: 'price_drop', from: 925_000, to: 900_000 }, home: home({}) }]),
    'Price drop: 12 Palm Way is now $900,000',
  )
  assert.equal(
    savedHomesSubject([
      { change: { kind: 'under_contract' }, home: home({}) },
      { change: { kind: 'sold' }, home: home({}) },
    ]),
    '2 of your saved homes changed',
  )
})
