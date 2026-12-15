/**
 * Run: node --import tsx/esm --test src/services/staleOnFailureCache.test.ts
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { StaleOnFailureCache } from './staleOnFailureCache.js'

const settle = () => new Promise((r) => setTimeout(r, 0))

describe('StaleOnFailureCache', () => {
  it('returns nothing until the first build finishes, without waiting for it', async () => {
    const cache = new StaleOnFailureCache<string>(60_000)
    assert.equal(cache.read('k', 1_000, async () => 'good'), undefined)
    await settle()
    assert.equal(cache.read('k', 1_000, async () => 'other'), 'good')
  })

  it('serves the stale value while rebuilding and after a failed rebuild', async () => {
    let t = 0
    const cache = new StaleOnFailureCache<string>(60_000, () => t)
    cache.read('k', 1_000, async () => 'good')
    await settle()
    t = 2_000 // expired
    assert.equal(cache.read('k', 1_000, async () => { throw new Error('429') }), 'good')
    await settle()
    assert.equal(cache.read('k', 1_000, async () => 'new'), 'good') // cooling down
  })

  it('does not rebuild again during the cooldown', async () => {
    let t = 0
    let builds = 0
    const cache = new StaleOnFailureCache<string>(60_000, () => t)
    const failing = async () => { builds++; throw new Error('429') }
    cache.read('k', 1_000, failing)
    await settle()
    t = 30_000
    cache.read('k', 1_000, failing)
    await settle()
    assert.equal(builds, 1)
    t = 61_000
    cache.read('k', 1_000, async () => { builds++; return 'ok' })
    await settle()
    assert.equal(cache.read('k', 1_000, failing), 'ok')
    assert.equal(builds, 2)
  })

  it('runs one rebuild at a time per key', async () => {
    let builds = 0
    const cache = new StaleOnFailureCache<number>(60_000)
    const build = async () => { builds++; await new Promise((r) => setTimeout(r, 10)); return 7 }
    cache.read('k', 1_000, build)
    cache.read('k', 1_000, build)
    await new Promise((r) => setTimeout(r, 20))
    assert.equal(builds, 1)
    assert.equal(cache.read('k', 1_000, build), 7)
  })
})
