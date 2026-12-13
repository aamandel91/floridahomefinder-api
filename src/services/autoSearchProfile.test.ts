import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildAutoSearchFilters,
  decay,
  describeAutoSearch,
  nicheHints,
  roundPriceDown,
  roundPriceUp,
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
    waterfront: false,
    city: 'Boca Raton',
    ...o,
  }
}

describe('helpers', () => {
  it('halves weight every 14 days', () => {
    assert.equal(decay(0), 1)
    assert.equal(decay(14), 0.5)
    assert.equal(decay(28), 0.25)
  })
  it('weighted percentile follows the weights', () => {
    assert.equal(weightedPercentile([[1, 1], [2, 1], [3, 8]], 0.2), 2)
    assert.equal(weightedPercentile([], 0.5), undefined)
  })
  it('rounds prices to coarse steps', () => {
    assert.equal(roundPriceDown(612_000), 600_000)
    assert.equal(roundPriceUp(612_000), 625_000)
    assert.equal(roundPriceUp(1_210_000), 1_250_000)
    assert.equal(roundPriceDown(3_450_000), 3_400_000)
  })
  it('reads niche slugs', () => {
    assert.deepEqual(nicheHints('waterfront-homes'), { waterfront: true })
    assert.deepEqual(nicheHints('condos'), { homeType: 'condo' })
    assert.deepEqual(nicheHints('luxury-homes'), {})
  })
})

describe('buildAutoSearchFilters', () => {
  it('needs 3 distinct homes', () => {
    assert.equal(buildAutoSearchFilters([home('A'), home('B'), home('A')], new Set(), NOW), null)
  })

  it('builds a padded price band, beds, baths and the city', () => {
    const f = buildAutoSearchFilters(
      [home('A', { price: 550_000 }), home('B', { price: 600_000 }), home('C', { price: 650_000, beds: 4 })],
      new Set(),
      NOW,
    )
    assert.deepEqual(f, {
      listingStatus: 'active',
      city: ['Boca Raton'],
      minPrice: 475_000,
      maxPrice: 725_000,
      minBeds: 3,
      minBaths: 2,
    })
  })

  it('recent and favorited homes outweigh old ones', () => {
    const rows = [
      // Old Fort Lauderdale browsing, 60 days ago
      ...['A', 'B', 'C', 'D'].map((k) => home(k, { city: 'Fort Lauderdale', lastAt: daysAgo(60) })),
      // This week: Delray, one favorited
      home('E', { city: 'Delray Beach' }),
      home('F', { city: 'Delray Beach' }),
    ]
    const f = buildAutoSearchFilters(rows, new Set(['F']), NOW)!
    assert.deepEqual(f.city, ['Delray Beach'])
  })

  it('takes up to 3 cities that cover most interest', () => {
    const rows = [
      home('A', { city: 'Boca Raton' }),
      home('B', { city: 'Boca Raton' }),
      home('C', { city: 'Delray Beach' }),
      home('D', { city: 'Boynton Beach' }),
      home('E', { city: 'Jupiter' }),
    ]
    const f = buildAutoSearchFilters(rows, new Set(), NOW)!
    assert.equal(f.city.length, 3)
    assert.ok(f.city.includes('Boca Raton'))
  })

  it('neighborhood and niche pages steer city and features', () => {
    const rows: BrowseRow[] = [
      home('A', { city: 'Jupiter', waterfront: true, homeType: 'condo' }),
      home('B', { city: 'Jupiter', waterfront: false, homeType: 'condo' }),
      home('C', { city: 'Jupiter', waterfront: true, homeType: 'condo' }),
      { kind: 'area', key: 'jupiter||waterfront-homes', count: 4, lastAt: daysAgo(1), city: 'Jupiter', niche: 'waterfront-homes' },
    ]
    const f = buildAutoSearchFilters(rows, new Set(), NOW)!
    assert.equal(f.waterfront, 'Y')
    assert.equal(f.listingType, 'condo')
  })

  it('mixed houses and condos searches both', () => {
    const rows = [
      home('A', { homeType: 'condo' }),
      home('B', { homeType: 'house' }),
      home('C', { homeType: 'condo' }),
      home('D', { homeType: 'house' }),
    ]
    assert.equal(buildAutoSearchFilters(rows, new Set(), NOW)!.listingType, 'allListings')
  })

  it('ignores rental niche pages and history past 90 days', () => {
    const rows: BrowseRow[] = [
      home('A'),
      home('B'),
      home('C', { lastAt: daysAgo(120), city: 'Miami' }),
      { kind: 'area', key: 'miami||rentals', count: 50, lastAt: daysAgo(1), city: 'Miami', niche: 'rentals' },
    ]
    assert.equal(buildAutoSearchFilters(rows, new Set(), NOW), null)
  })
})

describe('describeAutoSearch', () => {
  it('reads like a note', () => {
    assert.equal(
      describeAutoSearch({
        listingStatus: 'active',
        city: ['Boca Raton', 'Delray Beach'],
        minPrice: 550_000,
        maxPrice: 700_000,
        minBeds: 3,
        waterfront: 'Y',
      }),
      'Boca Raton, Delray Beach · $550,000–$700,000 · 3+ beds · waterfront',
    )
  })
})

describe('area pages and city spelling', () => {
  it('boosts a viewed city from its page URL name but never adds an unseen city', () => {
    const rows: BrowseRow[] = [
      home('A', { city: 'Port St. Lucie' }),
      home('B', { city: 'Jupiter' }),
      home('C', { city: 'Jupiter' }),
      { kind: 'area', key: 'port st lucie||', count: 6, lastAt: daysAgo(1), city: 'Port St Lucie' },
      { kind: 'area', key: 'stuart||', count: 20, lastAt: daysAgo(1), city: 'Stuart' },
    ]
    const f = buildAutoSearchFilters(rows, new Set(), NOW)!
    assert.deepEqual(f.city, ['Jupiter', 'Port St. Lucie'])
  })
})
