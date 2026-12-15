/**
 * Run: node --import tsx/esm --test src/services/buyerNegotiation.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  financingShares,
  summarizeNegotiation,
  toNegotiationSale,
} from './buyerNegotiation.js'
import StatsService, { MARKET_STATS_PROPERTY_TYPES } from './stats.js'

function row(mls: string, sold: number, first: number, dom: number, cumDom?: number, boardId = 175) {
  return {
    mlsNumber: mls,
    boardId,
    soldPrice: sold,
    listPrice: sold,
    daysOnMarket: dom,
    raw: { OriginalListPrice: String(first), ...(cumDom != null ? { CumulativeDaysOnMarket: String(cumDom) } : {}) },
  }
}

describe('buyer negotiation stats', () => {
  it('uses the first asking price and the longer of the two day counts', () => {
    // 1000 NW 17th Ave, Boca: first asked $819,900, sold $650,000.
    const sale = toNegotiationSale(row('A11880318', 650_000, 819_900, 374, 400))
    assert.equal(sale?.firstPrice, 819_900)
    assert.equal(sale?.dom, 400)
  })

  it('falls back to originalPrice, then listPrice, when the raw field is missing', () => {
    assert.equal(
      toNegotiationSale({ mlsNumber: 'X1', soldPrice: 100, originalPrice: 120, listPrice: 110 })?.firstPrice,
      120,
    )
    assert.equal(toNegotiationSale({ mlsNumber: 'X2', soldPrice: 100, listPrice: 110 })?.firstPrice, 110)
  })

  it('drops rows with missing or implausible prices', () => {
    assert.equal(toNegotiationSale({ mlsNumber: 'X', soldPrice: 0, listPrice: 100 }), null)
    assert.equal(toNegotiationSale(row('Y', 10_000, 500_000, 3)), null)
  })

  it('counts a sale once when both boards carry it', () => {
    const out = summarizeNegotiation({
      scopeLabel: 'Boca Raton',
      fromMonth: '2026-06',
      toMonth: '2026-11',
      rows: [row('A1', 90, 100, 10, undefined, 175), row('A1', 90, 100, 10, undefined, 177), row('A2', 110, 100, 4)],
      sampled: false,
      financingCounts: {},
    })
    assert.equal(out.salesCount, 2)
    assert.equal(out.soldBelowFirstAskPct, 50)
    assert.equal(out.medianSaleToFirstPct, 100)
    assert.equal(out.medianDom, 7)
  })

  it('builds price bands by first asking price and hides thin bands', () => {
    const rows = [
      ...Array.from({ length: 6 }, (_, i) => row(`L${i}`, 285_000, 300_000, 30 + i)),
      ...Array.from({ length: 4 }, (_, i) => row(`H${i}`, 2_500_000, 3_000_000, 90)),
    ]
    const out = summarizeNegotiation({
      scopeLabel: 'X',
      fromMonth: '2026-06',
      toMonth: '2026-11',
      rows,
      sampled: false,
      financingCounts: {},
    })
    assert.deepEqual(
      out.bands.map((b) => [b.label, b.sales, b.medianSaleToFirstPct]),
      [['Under $400K', 6, 95]],
    )
  })

  it('groups buyer financing into five buckets', () => {
    // Boca Raton closed sales since 2026-06-01, Repliers raw.BuyerFinancing aggregate.
    const { total, shares } = financingShares({
      Cash: 1091, Conventional: 658, Fha: 30, Other: 27, Va: 18, Private: 8,
      SellerFinancing: 5, Exchange1031: 3, Cryptocurrency: 2, Contract: 1,
    })
    assert.equal(total, 1843)
    assert.deepEqual(
      shares.map((s) => [s.key, s.pct]),
      [['cash', 59], ['conventional', 36], ['fha', 2], ['va', 1], ['other', 2]],
    )
  })

  it('queries homes only, sold, both boards, by closing month', async () => {
    const calls: Record<string, unknown>[] = []
    const repliers = {
      search: async (params: Record<string, unknown>) => {
        calls.push(params)
        if (params.listings === false) return { aggregates: { raw: { BuyerFinancing: { Cash: 3 } } } }
        return { count: 1, numPages: 1, listings: [row(`M${calls.length}`, 95, 100, 20)] }
      },
    }
    const svc = new StatsService(repliers as any, {} as any)
    const out = await (svc as any)._computeBuyerNegotiation('Boca Raton', { city: ['Boca Raton'] })
    assert.equal(calls.length, 7) // financing + 6 months
    for (const params of calls) {
      assert.deepEqual(params.propertyType, MARKET_STATS_PROPERTY_TYPES)
      assert.equal(params.lastStatus, 'Sld')
      assert.equal(params.boardId, undefined)
      assert.ok(params.minClosedDate && params.maxClosedDate)
    }
    assert.equal(out.salesCount, 6)
    assert.equal(out.sampled, false)
    assert.equal(out.financing.shares[0].pct, 100)
  })

  it('flags a sample when a month has more than three pages', async () => {
    const repliers = {
      search: async (params: Record<string, unknown>) =>
        params.listings === false
          ? { aggregates: {} }
          : { numPages: 5, listings: [row(`P${Math.random()}`, 95, 100, 20)] },
    }
    const svc = new StatsService(repliers as any, {} as any)
    const out = await (svc as any)._computeBuyerNegotiation('Palm Beach', { area: ['Palm Beach'] })
    assert.equal(out.sampled, true)
    assert.equal(out.salesCount, 18) // 6 months x 3 pages
  })
})
