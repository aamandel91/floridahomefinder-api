/**
 * Run: node --import tsx/esm --test src/services/staleOnFailureCache.test.ts
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { StaleOnFailureCache } from './staleOnFailureCache.js'

describe('StaleOnFailureCache', () => {
  it('serves the last good value when a rebuild fails', async () => {
    let t = 0
    const cache = new StaleOnFailureCache<string>(60_000, () => t)
    assert.equal(await cache.get('k', 1_000, async () => 'good'), 'good')
    t = 2_000 // expired
    assert.equal(await cache.get('k', 1_000, async () => { throw new Error('429') }), 'good')
  })

  it('does not rebuild again during the cooldown', async () => {
    let t = 0
    let builds = 0
    const cache = new StaleOnFailureCache<string>(60_000, () => t)
    const failing = async () => { builds++; throw new Error('429') }
    await assert.rejects(cache.get('k', 1_000, failing))
    t = 30_000
    await assert.rejects(cache.get('k', 1_000, failing))
    assert.equal(builds, 1)
    t = 61_000
    assert.equal(await cache.get('k', 1_000, async () => { builds++; return 'ok' }), 'ok')
    assert.equal(builds, 2)
  })

  it('shares one rebuild between concurrent callers', async () => {
    let builds = 0
    const cache = new StaleOnFailureCache<number>(60_000)
    const build = async () => { builds++; await new Promise((r) => setTimeout(r, 10)); return 7 }
    const [a, b] = await Promise.all([cache.get('k', 1_000, build), cache.get('k', 1_000, build)])
    assert.equal(a + b, 14)
    assert.equal(builds, 1)
  })
})
