import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { weightedMedian } from './cma.js'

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
