import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { currentMonthStart, fromIndexDoc, monthEnd, previousMonthStart, toIndexDoc } from './soldListingIndex.js'
import type { ListingSitemapRow } from './listingSitemapRows.js'

const row: ListingSitemapRow = {
  mlsNumber: 'A11121542',
  updatedOn: '2024-03-08',
  images: ['IMG-1.jpg', 'IMG-2.jpg'],
  hideAddress: false,
  address: {
    streetNumber: '1861',
    streetName: 'Eagle Trace',
    streetSuffix: 'Blvd',
    streetDirection: 'W',
    unitNumber: '',
    city: 'Coral Springs',
    state: 'FL',
    zip: '33071',
  },
}

describe('sold listing index helpers', () => {
  it('steps back one month at a time', () => {
    assert.equal(previousMonthStart('2026-12-01'), '2026-11-01')
    assert.equal(previousMonthStart('2026-01-01'), '2025-12-01')
    assert.equal(monthEnd('2024-02-01'), '2024-02-29')
    assert.equal(monthEnd('2026-12-01'), '2026-12-31')
    assert.equal(currentMonthStart(new Date('2026-12-13T15:00:00Z')), '2026-12-01')
  })

  it('stores one compact row per /homes/ path and reads it back', () => {
    const doc = toIndexDoc(row)
    assert.ok(doc)
    assert.equal(doc._id, '/homes/1861-w-eagle-trace-blvd-coral-springs-fl-33071')
    assert.equal(doc.soldDate, '2024-03-08')
    assert.equal(doc.image, 'IMG-1.jpg')
    assert.equal('unitNumber' in doc.address, false)
    const back = fromIndexDoc(doc)
    assert.equal(back.updatedOn, '2024-03-08')
    assert.deepEqual(back.images, ['IMG-1.jpg'])
    assert.equal(back.address.city, 'Coral Springs')
  })

  it('skips rows with no path or no sold date', () => {
    assert.equal(toIndexDoc({ ...row, hideAddress: true }), null)
    assert.equal(toIndexDoc({ ...row, updatedOn: null }), null)
  })
})
