import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { applyListPrice, blendEstimate, conditionFactor, marketGrowth, pickPriorSale } from './estimateBlend.js'

const NOW = new Date('2026-12-15T00:00:00Z')

describe('conditionFactor', () => {
  it('moves 5% per step and ignores unknown answers', () => {
    assert.equal(conditionFactor('dated'), -0.05)
    assert.equal(conditionFactor('average'), 0)
    assert.equal(conditionFactor('updated'), 0.05)
    assert.equal(conditionFactor('renovated'), 0.1)
    assert.equal(conditionFactor(undefined), 0)
    assert.equal(conditionFactor('bogus'), 0)
  })
})

describe('pickPriorSale', () => {
  const sale = (price: number, closed: string, extra: Record<string, unknown> = {}) => ({
    type: 'Sale',
    lastStatus: 'Sld',
    soldPrice: price,
    soldDate: closed,
    timestamps: { closedDate: `${closed}T00:00:00.000Z` },
    ...extra,
  })

  it('takes the newest closed sale between 6 months and 10 years old', () => {
    const p = pickPriorSale(
      [sale(300_000, '2019-05-01'), sale(410_000, '2022-08-10'), sale(500_000, '2026-10-01'), sale(150_000, '2012-01-01')],
      NOW,
    )
    assert.deepEqual(p, { price: 410_000, date: '2022-08-10' })
  })

  it('skips leases, unsold listings and tiny prices', () => {
    assert.equal(
      pickPriorSale(
        [
          sale(3_000, '2021-01-01', { type: 'Lease', lastStatus: 'Lsd' }),
          sale(400_000, '2021-01-01', { lastStatus: 'Exp' }),
          sale(10_000, '2021-01-01'),
        ],
        NOW,
      ),
      null,
    )
  })

  it('uses the closing date, not the board 175 contract date', () => {
    const p = pickPriorSale([{ ...sale(400_000, '2021-03-20'), soldDate: '2021-02-01' }], NOW)
    assert.equal(p?.date, '2021-03-20')
  })
})

describe('marketGrowth', () => {
  const years = {
    '2019': { med: 300_000, count: 500 },
    '2025': { med: 480_000, count: 300 },
    '2026': { med: 495_000, count: 250 },
    '2014': { med: 150_000, count: 4 },
  }
  it('divides this year by the sale year', () => {
    assert.equal(marketGrowth(years, 2019, NOW), 1.65)
  })
  it('falls back to last year when this year is thin', () => {
    assert.equal(marketGrowth({ ...years, '2026': { med: 600_000, count: 3 } }, 2019, NOW), 1.6)
  })
  it('refuses thin base years', () => {
    assert.equal(marketGrowth(years, 2014, NOW), null)
  })
})

describe('blendEstimate', () => {
  const base = { compsValue: 500_000, low: 470_000, high: 530_000, label: 'medium' as const }

  it('is the comps value when there is no condition or last sale', () => {
    const r = blendEstimate(base)
    assert.equal(r.value, 500_000)
    assert.equal(r.low, 470_000)
    assert.equal(r.label, 'medium')
  })

  it('applies the condition answer and shifts the range with it', () => {
    const r = blendEstimate({ ...base, condition: 'renovated' })
    assert.equal(r.value, 550_000)
    assert.equal(r.low, 517_000)
    assert.equal(r.high, 583_000)
  })

  it('blends 25% of a nearby last sale', () => {
    const r = blendEstimate({ ...base, lastSale: { price: 400_000, date: '2021-01-01', indexedValue: 460_000 } })
    assert.equal(r.value, 490_000)
    assert.equal(r.lastSale?.used, true)
    assert.equal(r.label, 'medium')
  })

  it('ignores a last sale more than 20% away and lowers confidence', () => {
    const r = blendEstimate({ ...base, lastSale: { price: 250_000, date: '2021-01-01', indexedValue: 380_000 } })
    assert.equal(r.value, 500_000)
    assert.equal(r.lastSale?.used, false)
    assert.equal(r.label, 'low')
  })

  it('compares the last sale with the condition-adjusted value', () => {
    // Renovated: 550k vs 450k indexed = 22% gap, so the old sale is not used.
    const r = blendEstimate({
      ...base,
      condition: 'renovated',
      lastSale: { price: 300_000, date: '2019-01-01', indexedValue: 450_000 },
    })
    assert.equal(r.value, 550_000)
    assert.equal(r.lastSale?.used, false)
  })
})

describe('applyListPrice', () => {
  const blend = { value: 600_000, low: 540_000, high: 660_000, label: 'medium' as const, lastSale: null }

  it('values a listed home 90% from list x 0.96, 10% from comps', () => {
    const r = applyListPrice(blend, 700_000)
    assert.equal(r.value, Math.round(0.9 * 0.96 * 700_000 + 0.1 * 600_000))
    assert.equal(r.low, Math.round(r.value * 0.95))
    assert.equal(r.label, 'high')
    assert.equal(r.listPrice, 700_000)
  })

  it('keeps the comps value when the home is not for sale', () => {
    const r = applyListPrice(blend, null)
    assert.equal(r.value, 600_000)
    assert.equal(r.label, 'medium')
    assert.equal(r.listPrice, null)
  })
})
