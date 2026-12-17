import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { hasPrivatePool, poolFactor, sameSeniorComps, weightedMedian } from './cma.js'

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
