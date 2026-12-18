import './reverseProspecting.env.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { monthRanges, splitRange, toSaleRow } from './neighborhoodSales.js'

test('month ranges cover the window with no gaps', () => {
  assert.deepEqual(monthRanges('2025-12-17', '2026-02-10'), [
    ['2025-12-17', '2025-12-31'],
    ['2026-01-01', '2026-01-31'],
    ['2026-02-01', '2026-02-10'],
  ])
})

test('a big range splits into two halves that do not overlap', () => {
  assert.deepEqual(splitRange('2026-03-01', '2026-03-31'), [
    ['2026-03-01', '2026-03-16'],
    ['2026-03-17', '2026-03-31'],
  ])
  assert.deepEqual(splitRange('2026-03-01', '2026-03-02'), [
    ['2026-03-01', '2026-03-01'],
    ['2026-03-02', '2026-03-02'],
  ])
  assert.equal(splitRange('2026-03-01', '2026-03-01'), null)
})

test('a sale row keeps MLS number, city, neighborhood, price and date', () => {
  const row = toSaleRow({
    mlsNumber: 'RX-11000000',
    soldPrice: '508000.00',
    soldDate: '2026-11-02T00:00:00.000Z',
    address: { city: 'Boca Raton', neighborhood: ' Sandalfoot Cove Sec 2 ' },
  })
  assert.deepEqual(row, {
    _id: 'RX-11000000',
    city: 'boca raton',
    neighborhood: 'Sandalfoot Cove Sec 2',
    soldPrice: 508000,
    soldDate: '2026-11-02',
  })
  assert.equal(toSaleRow({ mlsNumber: 'X', soldPrice: 0, soldDate: '2026-11-02', address: { city: 'A', neighborhood: 'B' } }), null)
  assert.equal(toSaleRow({ mlsNumber: 'X', soldPrice: 1, soldDate: '2026-11-02', address: { city: 'A' } }), null)
})
