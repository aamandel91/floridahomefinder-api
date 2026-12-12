/**
 * Run: node --import tsx/esm --test src/services/listingSitemapPlan.test.ts
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  locateSitemapPage,
  maxSegmentCount,
  packByCount,
  partitionListingSitemap,
  sitemapPageCount,
  sitemapStatusParams,
  splitSegmentByPrice,
  type SegmentFilter,
} from './listingSitemapPlan.js'
import { RplStandardStatus } from '../types/repliers.js'

describe('listing sitemap plan', () => {
  it('keeps a segment at least one page under the 10,000-result window', () => {
    assert.equal(maxSegmentCount(500), 9_500)
    assert.equal(maxSegmentCount(100), 9_900)
  })

  it('packs buckets without exceeding the max', () => {
    const groups = packByCount(
      [
        { key: 'a', count: 400 },
        { key: 'b', count: 700 },
        { key: 'c', count: 500 },
      ],
      1_000,
    )
    assert.equal(groups.length, 2)
    for (const group of groups) {
      const total = group.reduce((sum, item) => sum + item.count, 0)
      assert.ok(total <= 1_000)
    }
  })

  it('maps sitemap pages onto segment-local pages', () => {
    const segments = [
      { boardId: 1, cities: ['A'], count: 100 },
      { boardId: 1, cities: ['B'], count: 1_000 },
    ]
    assert.equal(sitemapPageCount(segments, 500), 3)
    assert.deepEqual(locateSitemapPage(segments, 1, 500)?.segment.cities, ['A'])
    assert.equal(locateSitemapPage(segments, 2, 500)?.pageInSegment, 1)
    assert.equal(locateSitemapPage(segments, 3, 500)?.pageInSegment, 2)
    assert.equal(locateSitemapPage(segments, 4, 500), null)
  })

  it('splits an oversized price range into window-sized pieces', async () => {
    const total = 20_000
    const ceiling = 1_000_000
    const countFn = async (filter: SegmentFilter) => {
      const min = filter.minPrice ?? 0
      const max = filter.maxPrice ?? ceiling
      const span = Math.max(0, Math.min(max, ceiling) - Math.max(min, 0))
      return Math.round((span / ceiling) * total)
    }

    const parts = await splitSegmentByPrice({ boardId: 175 }, total, countFn, 9_500)
    assert.ok(parts.length >= 3)
    for (const part of parts) assert.ok(part.count <= 9_500)
    const covered = parts.reduce((sum, part) => sum + part.count, 0)
    assert.ok(covered > 18_000)
  })

  it('partitions a fat city by zip and keeps every segment pageable', async () => {
    const max = 9_500
    const aggregate = async (field: 'city' | 'zip', filter: SegmentFilter) => {
      if (field === 'city' && !filter.city) {
        return [
          { key: 'Boca Raton', count: 100 },
          { key: 'Miami', count: 20_000 },
        ]
      }
      if (field === 'zip' && filter.city === 'Miami') {
        return [
          { key: '33101', count: 10_000 },
          { key: '33109', count: 10_000 },
        ]
      }
      return []
    }
    const count = async (filter: SegmentFilter) => {
      if (filter.zips?.length) {
        const min = filter.minPrice ?? 0
        const maxPrice = filter.maxPrice ?? 1_000_000
        const span = Math.max(0, Math.min(maxPrice, 1_000_000) - min)
        return Math.round((span / 1_000_000) * 10_000)
      }
      if (filter.city === 'Miami') return 20_000
      if (filter.cities?.includes('Boca Raton')) return 100
      if (!filter.city && !filter.cities?.length) return 20_100
      return 0
    }

    const segments = await partitionListingSitemap({
      boardIds: [175],
      segmentMax: max,
      aggregate,
      count,
    })

    assert.ok(segments.some((segment) => segment.cities?.includes('Boca Raton')))
    assert.ok(segments.every((segment) => segment.count <= max))
    assert.ok(sitemapPageCount(segments, 500) > Math.ceil(100 / 500))
  })

  it('pages the whole board by price when city buckets miss inventory', async () => {
    const segments = await partitionListingSitemap({
      boardIds: [175],
      segmentMax: 9_500,
      aggregate: async () => [{ key: 'Miami', count: 100 }],
      count: async (filter) => {
        if (filter.city || filter.cities?.length || filter.zips?.length) return 0
        const min = filter.minPrice ?? 0
        const maxPrice = filter.maxPrice ?? 1_000_000
        const span = Math.max(0, Math.min(maxPrice, 1_000_000) - min)
        return Math.round((span / 1_000_000) * 20_000)
      },
    })
    assert.ok(segments.every((segment) => !segment.cities && !segment.city))
    assert.ok(segments.every((segment) => segment.count <= 9_500))
    assert.ok(segments.reduce((sum, segment) => sum + segment.count, 0) > 18_000)
  })
})

describe('sitemapStatusParams', () => {
  it('asks for Active and Coming Soon on the active sitemap', () => {
    assert.deepEqual(sitemapStatusParams(false), {
      standardStatus: [RplStandardStatus.Active, RplStandardStatus.ComingSoon],
    })
  })

  it('asks for sales closed in the last 12 months on the sold sitemap', () => {
    assert.deepEqual(sitemapStatusParams(true, new Date('2026-12-12T12:00:00Z')), {
      standardStatus: [RplStandardStatus.Closed],
      minSoldDate: '2025-12-12',
    })
  })
})
