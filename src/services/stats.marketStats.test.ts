/**
 * Run: node --import tsx/esm --test src/services/stats.marketStats.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import StatsService, { MARKET_STATS_PROPERTY_TYPES, placeKeyVersion } from './stats.js'

function fakeRepliers() {
  const calls: Record<string, unknown>[] = []
  const repliers = {
    search: async (params: Record<string, unknown>) => {
      calls.push(params)
      return { count: 100, statistics: {} }
    },
  }
  return { calls, repliers }
}

describe('market dashboard stats', () => {
  it('counts homes only when no style filter is set', async () => {
    const { calls, repliers } = fakeRepliers()
    const svc = new StatsService(repliers as any, {} as any)
    await (svc as any)._computeMarketStats('Boca Raton', 'boca-raton', { city: ['Boca Raton'] }, 'city')
    assert.ok(calls.length > 0)
    for (const params of calls) {
      assert.deepEqual(params.propertyType, MARKET_STATS_PROPERTY_TYPES)
    }
  })

  it('leaves property type to the style filter on type pages', async () => {
    const { calls, repliers } = fakeRepliers()
    const svc = new StatsService(repliers as any, {} as any)
    await (svc as any)._computeMarketStats(
      'Boca Raton',
      'boca-raton',
      { city: ['Boca Raton'], style: ['Single Family Residence'] },
      'city',
    )
    for (const params of calls) {
      assert.equal(params.propertyType, undefined)
      assert.deepEqual(params.style, ['Single Family Residence'])
    }
  })

  it('reports no prior months of supply or absorption', async () => {
    const { repliers } = fakeRepliers()
    const svc = new StatsService(repliers as any, {} as any)
    const result = await (svc as any)._computeMarketStats('X', 'x', { city: ['X'] }, 'city')
    assert.equal(result.monthsOfInventory.prior, null)
    assert.equal(result.monthsOfInventory.pctChange, null)
    assert.equal(result.absorptionRate.prior, null)
  })
})

describe('placeKeyVersion', () => {
  it('gives period-spelled places a fresh cache key and leaves others alone', () => {
    assert.equal(placeKeyVersion('St. Lucie County'), 'v2:')
    assert.equal(placeKeyVersion('Port St. Lucie'), 'v2:')
    assert.equal(placeKeyVersion('Boca Raton'), '')
  })
})
