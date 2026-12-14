import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  STYLES,
  autoSearchTag,
  buildFromActivity,
  decay,
  describeAutoSearch,
  isMeaningfulChange,
  nicheHints,
  roundPriceDown,
  roundPriceUp,
  seedFromListing,
  seedFromPage,
  weightedPercentile,
  type BrowseRow,
} from './autoSearchProfile.js'

const NOW = new Date('2026-12-13T12:00:00Z')
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000)

function home(key: string, o: Partial<BrowseRow> = {}): BrowseRow {
  return {
    kind: 'listing',
    key,
    count: 1,
    lastAt: daysAgo(1),
    price: 600_000,
    beds: 3,
    baths: 2,
    homeType: 'house',
    city: 'Boca Raton',
    ...o,
  }
}
const none = new Map<string, Date>()

describe('helpers', () => {
  it('halves weight every 7 days', () => {
    assert.equal(decay(0), 1)
    assert.equal(decay(7), 0.5)
    assert.equal(decay(14), 0.25)
  })
  it('weighted percentile follows the weights', () => {
    assert.equal(weightedPercentile([[1, 1], [2, 1], [3, 8]], 0.2), 2)
    assert.equal(weightedPercentile([], 0.5), undefined)
  })
  it('rounds to $25K under $1M, $50K to $2M, $100K above', () => {
    assert.equal(roundPriceDown(612_000), 600_000)
    assert.equal(roundPriceUp(612_000), 625_000)
    assert.equal(roundPriceUp(1_210_000), 1_250_000)
    assert.equal(roundPriceDown(2_450_000), 2_400_000)
  })
  it('reads niche slugs', () => {
    assert.deepEqual(nicheHints('waterfront-homes'), { feature: 'waterfront' })
    assert.deepEqual(nicheHints('homes-with-pool'), { feature: 'pool' })
    assert.deepEqual(nicheHints('55-plus-communities'), { senior: true })
    assert.deepEqual(nicheHints('country-club'), { feature: 'golf' })
    assert.deepEqual(nicheHints('condos'), { homeType: 'condo' })
  })
})

describe('Phase 2: one view is enough', () => {
  it('uses the home city, price ±20%, beds ±1 and its type', () => {
    const r = seedFromListing(home('A', { price: 500_000, beds: 3, homeType: 'condo' }))!
    assert.equal(r.basis, 'one_listing')
    assert.deepEqual(r.filters, {
      listingStatus: 'active',
      city: ['Boca Raton'],
      minPrice: 400_000,
      maxPrice: 600_000,
      minBeds: 2,
      maxBeds: 4,
      style: STYLES.condo,
      senior55: 'N',
    })
    assert.ok(r.reasons.some((x) => x.startsWith('City: Boca Raton')))
  })
  it('prefers the home community, and keeps its MLS features', () => {
    const r = seedFromListing(
      home('A', { neighborhood: 'Boca West', pool: true, membership: true, golf: true, senior: false }),
    )!
    assert.deepEqual(r.filters.neighborhood, ['Boca West'])
    assert.equal(r.filters.pool, 'Y')
    assert.equal(r.filters.membership, 'Y')
    assert.equal(r.filters.golf, 'Y')
    assert.equal(r.filters.senior55, 'N')
  })
  it('a 55+ home seeds a 55+ only search', () => {
    assert.equal(seedFromListing(home('A', { senior: true }))!.filters.senior55, 'Y')
  })
})

describe('Phase 2: registration page seed', () => {
  it('a search page seeds from its filters', () => {
    const r = seedFromPage({
      kind: 'search',
      key: 'k',
      count: 1,
      lastAt: NOW,
      cities: ['Delray Beach', 'Boynton Beach'],
      minPrice: 400_000,
      maxPrice: 700_000,
      minBeds: 3,
    })!
    assert.equal(r.basis, 'registration_page')
    assert.deepEqual(r.filters.city, ['Delray Beach', 'Boynton Beach'])
    assert.equal(r.filters.minBeds, 3)
  })
  it('a niche page seeds its city and feature', () => {
    const r = seedFromPage({
      kind: 'area',
      key: 'k',
      count: 1,
      lastAt: NOW,
      city: 'Jupiter',
      niche: 'waterfront-homes',
    })!
    assert.deepEqual(r.filters.city, ['Jupiter'])
    assert.equal(r.filters.waterfront, 'Y')
  })
})

describe('buildFromActivity', () => {
  it('builds price 20th-80th percentile padded 10%, min beds and city', () => {
    const r = buildFromActivity(
      [home('A', { price: 550_000 }), home('B', { price: 600_000 }), home('C', { price: 650_000, beds: 4 })],
      none,
      NOW,
    )!
    assert.equal(r.filters.minPrice, 475_000)
    assert.equal(r.filters.maxPrice, 725_000)
    assert.equal(r.filters.minBeds, 3)
    assert.deepEqual(r.filters.city, ['Boca Raton'])
    assert.equal(r.filters.minBaths, undefined) // fewer than 5 views
  })

  it('favorites (x4) and recent views outweigh old views', () => {
    const rows = [
      ...['A', 'B', 'C', 'D'].map((k) => home(k, { city: 'Fort Lauderdale', lastAt: daysAgo(25) })),
      home('E', { city: 'Delray Beach' }),
    ]
    const r = buildFromActivity(rows, new Map([['E', daysAgo(1)]]), NOW)!
    assert.deepEqual(r.filters.city, ['Delray Beach'])
  })

  it('ignores activity older than 30 days', () => {
    assert.equal(buildFromActivity([home('A', { lastAt: daysAgo(40) })], none, NOW), null)
  })

  it('caps repeat views at +3', () => {
    const rows = [home('A', { count: 20, city: 'Jupiter' }), home('B'), home('C'), home('D'), home('E')]
    const r = buildFromActivity(rows, none, NOW)!
    // Jupiter's one home counts 4 views; Boca's four homes count 4: both kept
    assert.deepEqual(r.filters.city, ['Boca Raton', 'Jupiter'])
  })

  it('picks a community when it holds 40% of the activity', () => {
    const rows = [
      home('A', { neighborhood: 'Boca West' }),
      home('B', { neighborhood: 'Boca West' }),
      home('C', { city: 'Delray Beach' }),
      home('D', { city: 'Boynton Beach' }),
    ]
    const r = buildFromActivity(rows, none, NOW)!
    assert.deepEqual(r.filters.city, ['Boca Raton'])
    assert.deepEqual(r.filters.neighborhood, ['Boca West'])
    assert.ok(r.reasons[0]!.startsWith('Community: Boca West'))
  })

  it('uses a zip only when they searched or browsed it', () => {
    const rows: BrowseRow[] = [
      home('A', { zip: '33433' }),
      home('B', { zip: '33433', city: 'Delray Beach' }),
      { kind: 'search', key: 's', count: 2, lastAt: daysAgo(1), zip: '33433' },
    ]
    assert.equal(buildFromActivity(rows, none, NOW)!.filters.zip, '33433')
    assert.equal(buildFromActivity(rows.slice(0, 2), none, NOW)!.filters.zip, undefined)
  })

  it('takes cities covering 70% of activity, up to 3', () => {
    const rows = [
      home('A', { city: 'Boca Raton' }),
      home('B', { city: 'Delray Beach' }),
      home('C', { city: 'Boynton Beach' }),
      home('D', { city: 'Jupiter' }),
      home('E', { city: 'Stuart' }),
    ]
    assert.equal(buildFromActivity(rows, none, NOW)!.filters.city!.length, 3)
  })

  it('area pages boost a viewed city by its URL name but never add an unseen one', () => {
    const rows: BrowseRow[] = [
      home('A', { city: 'Port St. Lucie' }),
      home('B', { city: 'Jupiter' }),
      home('C', { city: 'Jupiter' }),
      { kind: 'area', key: 'a', count: 6, lastAt: daysAgo(1), city: 'Port St Lucie' },
      { kind: 'area', key: 'b', count: 20, lastAt: daysAgo(1), city: 'Stuart' },
    ]
    const city = buildFromActivity(rows, none, NOW)!.filters.city!
    assert.ok(city.includes('Port St. Lucie'))
    assert.ok(!city.includes('Stuart'))
  })

  it('includes every home type with 20%+ of the weight', () => {
    const rows = [
      home('A', { homeType: 'condo' }),
      home('B', { homeType: 'condo' }),
      home('C', { homeType: 'condo' }),
      home('D', { homeType: 'townhouse' }),
      home('E', { homeType: 'house' }),
      home('F', { homeType: 'condo' }),
      home('G', { homeType: 'condo' }),
      home('H', { homeType: 'condo' }),
    ]
    const r = buildFromActivity(rows, none, NOW)!
    assert.deepEqual(r.filters.style, STYLES.condo) // townhouse and house are 12.5% each
  })

  it('adds pool, gated, golf, membership only at 80% of 5+ views', () => {
    const five = ['A', 'B', 'C', 'D', 'E'].map((k, i) =>
      home(k, { pool: true, membership: true, gated: i < 3, golf: true }),
    )
    const r = buildFromActivity(five, none, NOW)!
    assert.equal(r.filters.pool, 'Y')
    assert.equal(r.filters.membership, 'Y')
    assert.equal(r.filters.golf, 'Y')
    assert.equal(r.filters.gated, undefined) // 60%
    const four = buildFromActivity(five.slice(0, 4), none, NOW)!
    assert.equal(four.filters.pool, undefined) // fewer than 5 views
  })

  it('leaves 55+ out unless half of views are 55+', () => {
    const mostlyNot = [home('A', { senior: true }), home('B'), home('C')]
    assert.equal(buildFromActivity(mostlyNot, none, NOW)!.filters.senior55, 'N')
    const half = [home('A', { senior: true }), home('B', { senior: true }), home('C')]
    assert.equal(buildFromActivity(half, none, NOW)!.filters.senior55, 'Y')
  })

  it('ignores rental niche pages', () => {
    const rows: BrowseRow[] = [
      { kind: 'area', key: 'r', count: 50, lastAt: daysAgo(1), city: 'Miami', niche: 'rentals' },
    ]
    assert.equal(buildFromActivity(rows, none, NOW), null)
  })
})

describe('isMeaningfulChange', () => {
  const base = {
    listingStatus: 'active' as const,
    city: ['Boca Raton'],
    minPrice: 500_000,
    maxPrice: 700_000,
    minBeds: 3,
  }
  it('ignores small price moves', () => {
    assert.equal(isMeaningfulChange(base, { ...base, minPrice: 525_000, maxPrice: 725_000 }), false)
  })
  it('flags new locations, a 15% price move, beds, types and features', () => {
    assert.equal(isMeaningfulChange(base, { ...base, city: ['Delray Beach'] }), true)
    assert.equal(isMeaningfulChange(base, { ...base, minPrice: 600_000, maxPrice: 800_000 }), true)
    assert.equal(isMeaningfulChange(base, { ...base, minBeds: 4 }), true)
    assert.equal(isMeaningfulChange(base, { ...base, style: STYLES.condo }), true)
    assert.equal(isMeaningfulChange(base, { ...base, pool: 'Y' }), true)
  })
})

describe('describeAutoSearch', () => {
  it('reads like the SOW example', () => {
    assert.equal(
      describeAutoSearch({
        listingStatus: 'active',
        city: ['Boca Raton'],
        neighborhood: ['Boca West'],
        minPrice: 600_000,
        maxPrice: 900_000,
        minBeds: 3,
        maxBeds: 4,
        style: STYLES.house,
        membership: 'Y',
        senior55: 'N',
      }),
      '3-4 bedroom single-family homes in Boca West in Boca Raton between $600,000 and $900,000, with a membership club',
    )
  })
})

it('auto-search tag defaults to "FHF Auto Search" and can be overridden', () => {
  const saved = process.env['AUTO_SEARCH_TAG']
  delete process.env['AUTO_SEARCH_TAG']
  assert.equal(autoSearchTag(), 'FHF Auto Search')
  process.env['AUTO_SEARCH_TAG'] = ' New Lead Auto '
  assert.equal(autoSearchTag(), 'New Lead Auto')
  if (saved === undefined) delete process.env['AUTO_SEARCH_TAG']
  else process.env['AUTO_SEARCH_TAG'] = saved
})
