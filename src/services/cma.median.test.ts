import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { adjustCompPrices, hasPrivatePool, lotSqftOf, poolFactor, sameSeniorComps, weightedMedian } from './cma.js'

describe('weightedMedian', () => {
  it('ignores one far-off value that would move a mean', () => {
    const v = weightedMedian([
      { value: 400, weight: 1 },
      { value: 410, weight: 1 },
      { value: 420, weight: 1 },
      { value: 1200, weight: 1 },
    ])
    assert.equal(v, 410)
  })

  it('follows the weights', () => {
    assert.equal(weightedMedian([{ value: 300, weight: 0.2 }, { value: 500, weight: 0.9 }]), 500)
  })
})

describe('pool adjustment', () => {
  it('reads the form answer as a private pool or not', () => {
    assert.equal(hasPrivatePool(''), undefined)
    assert.equal(hasPrivatePool('None'), false)
    assert.equal(hasPrivatePool('In Ground'), true)
    assert.equal(hasPrivatePool('In Ground, Community'), false)
    assert.equal(hasPrivatePool('Association, Heated'), false)
    assert.equal(hasPrivatePool('In Ground, Association, Private'), true)
  })

  it('moves a comp 5% only when one side has a pool and both are known', () => {
    assert.equal(poolFactor(true, false), 1.05)
    assert.equal(poolFactor(false, true), 0.95)
    assert.equal(poolFactor(true, true), 1)
    assert.equal(poolFactor(undefined, false), 1)
    assert.equal(poolFactor(true, undefined), 1)
  })
})

describe('55+ comps', () => {
  const comps = [{ senior: true }, { senior: true }, { senior: true }, { senior: false }, {}]
  it('keeps only same-kind comps when 3+ exist', () => {
    assert.equal(sameSeniorComps(comps, true).length, 3)
  })
  it('falls back to all comps when fewer than 3 match, or the home is unknown', () => {
    assert.equal(sameSeniorComps(comps, false).length, 5)
    assert.equal(sameSeniorComps(comps, undefined).length, 5)
  })
})

describe('per-comp adjustments', () => {
  const base = { soldPrice: 500_000, sqft: 2000, baths: 2, lotSqft: 8000, yearBuilt: 1990, pool: false }

  it('leaves an identical comp at its sold price', () => {
    const [v] = adjustCompPrices([base, base, base], { sqft: 2000, numBathrooms: 2, lotSqft: 8000, yearBuilt: 1990, pool: false })
    assert.equal(v, 500_000)
  })

  it('adds 50% of the median $/sqft per sq ft past the first 100, 2.5% per full bath, 5% for a pool', () => {
    const [v] = adjustCompPrices([base, base, base], { sqft: 2150, numBathrooms: 3.5, pool: true })
    // 0.5 * 250 * (150 - 100) + 0.025 * 500k * 1 + 0.05 * 500k
    assert.equal(Math.round(v!), 500_000 + 6_250 + 12_500 + 25_000)
  })

  it('ignores the first 100 sq ft of difference either way', () => {
    assert.equal(adjustCompPrices([base, base, base], { sqft: 1920 })[0], 500_000)
  })

  it('adds 1.5% of the median comp price per garage space', () => {
    const g = { ...base, garageSpaces: 1 }
    assert.equal(Math.round(adjustCompPrices([g, g, g], { sqft: 2000, garageSpaces: 3 })[0]!), 500_000 + 15_000)
  })

  it('caps lot and age adjustments at 5% of the comp price', () => {
    const [v] = adjustCompPrices([base, base, base], { sqft: 2000, lotSqft: 200_000, yearBuilt: 2025 })
    assert.equal(Math.round(v!), 500_000 + 25_000 + 25_000)
  })
})

describe('lotSqftOf', () => {
  it('prefers acres, then size, then the MLS sq ft field', () => {
    assert.equal(lotSqftOf({ acres: '0.25', size: '9,000' }), 10_890)
    assert.equal(lotSqftOf({ size: '9,000' }), 9000)
    assert.equal(lotSqftOf({}, '7500'), 7500)
    assert.equal(lotSqftOf(null), undefined)
  })
})
