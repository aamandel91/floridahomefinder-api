import './testEnv.js'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import { daysAgo, priceBand, scoreHotLeads, storyHeadline, topCounts, type HotEvent } from './leadScoring.js'
import { browsingCoversArea, pricesOverlap, searchCoversArea } from './prospectMatch.js'
import {
  median,
  monthlyPayment,
  priceCutStats,
  pricePosition,
  rankComps,
  tierOf,
  timeAdjust,
  toComp,
  zipTrendPerMonth,
  type Comp,
  type Subject,
} from './sellerReportRules.js'
import { HEAVY_PER_MINUTE, hit, resetRateLimits, takeHeavySlot } from './rateLimit.js'
import { createdIdFrom, defaultSummary, redact, sameDoc, shorten } from './writes.js'
import { effectiveScopes, SCOPES_VERSION } from '../models/ApiKey.js'

const ev = (kind: string, email: string, at: string, mls?: string): HotEvent => ({
  kind,
  occurredAt: at,
  data: { lead: { email }, property: mls ? { mlsNumber: mls, address: `${mls} St` } : undefined },
})

describe('hot lead scoring', () => {
  it('one tour request beats many views (a kind counts at most 5 times)', () => {
    const events = [
      ...Array.from({ length: 40 }, (_, i) => ev('lead.property_view', 'viewer@x.com', `2026-12-1${i % 9}T10:00:00Z`)),
      ev('lead.tour_request', 'Tour@X.com ', '2026-12-10T10:00:00Z', 'A1'),
    ]
    const leads = scoreHotLeads(events, 'floridahomefinder')
    assert.equal(leads[0]!.email, 'tour@x.com')
    assert.equal(leads[1]!.score, 5)
    assert.equal(leads[1]!.why, 'view x40')
    assert.equal(leads[0]!.homes[0]!.mlsNumber, 'A1')
    assert.equal(leads[0]!.site, 'floridahomefinder')
  })

  it('ignores unknown kinds and events with no email', () => {
    assert.deepEqual(scoreHotLeads([ev('lead.unknown', 'a@x.com', '2026-12-01'), ev('lead.favorite', '', '2026-12-01')], 's'), [])
  })

  it('newest wins a tie and keeps the event site', () => {
    const a = { ...ev('lead.favorite', 'a@x.com', '2026-12-01T00:00:00Z'), site: 'countryclub' }
    const b = ev('lead.favorite', 'b@x.com', '2026-12-05T00:00:00Z')
    const leads = scoreHotLeads([a, b], 'floridahomefinder')
    assert.deepEqual(leads.map((l) => l.email), ['b@x.com', 'a@x.com'])
    assert.equal(leads[1]!.site, 'countryclub')
  })

  it('topCounts, daysAgo, priceBand', () => {
    assert.deepEqual(topCounts(['33432', '33431', '33432', undefined]), [
      { value: '33432', count: 2 },
      { value: '33431', count: 1 },
    ])
    const now = new Date('2026-12-17T12:00:00Z')
    assert.equal(daysAgo('2026-12-15T11:00:00Z', now), 2)
    assert.equal(daysAgo('not a date', now), null)
    assert.equal(daysAgo(undefined, now), null)
    assert.equal(priceBand([1, 2]), undefined)
    assert.deepEqual(priceBand([100, 200, 300, 400, 500]), { low: 200, high: 400 })
  })

  it('storyHeadline reads plainly', () => {
    const lines = storyHeadline({
      email: 'a@x.com',
      views30: 1,
      favorites: 0,
      activeSearches: 2,
      lastActivityAt: new Date('2026-12-16T12:00:00Z'),
      topZips: [{ value: '33432', count: 3 }],
      priceBand: { low: 500_000, high: 750_000 },
      now: new Date('2026-12-17T12:00:00Z'),
    })
    assert.equal(lines[0], 'a@x.com: last on the site 1 day ago.')
    assert.equal(lines[1], '1 home view in 30 days, 0 saved homes, 2 active saved searches.')
    assert.equal(lines[2], 'Looking in 33432 (3), mostly $500K to $750K.')
    assert.equal(lines[3], 'No call, text or agent email on record.')
  })
})

describe('area prospect matching', () => {
  it('price ranges overlap with 10% tolerance on the search side', () => {
    assert.equal(pricesOverlap(500_000, 700_000, 750_000, 900_000), true) // 750K * 0.9 = 675K
    assert.equal(pricesOverlap(500_000, 600_000, 750_000, 900_000), false)
    assert.equal(pricesOverlap(undefined, undefined, undefined, undefined), true)
  })

  it('saved search must name the city or ZIP, not be a rental, and fit price and beds', () => {
    const ask = { cities: ['Boca Raton'], zips: [], minPrice: 500_000, maxPrice: 800_000, minBeds: 3 }
    assert.match(searchCoversArea({ name: 'Boca', filters: { city: ['boca raton'], minPrice: 600000 } }, ask) ?? '', /Boca Raton \$600K to any/)
    assert.equal(searchCoversArea({ filters: { city: 'Boca Raton', listingStatus: 'rent' } }, ask), null)
    assert.equal(searchCoversArea({ filters: { city: 'Delray Beach' } }, ask), null)
    assert.equal(searchCoversArea({ filters: { city: 'Boca Raton', minBeds: 5 } }, ask), null)
    assert.notEqual(searchCoversArea({ filters: { zip: ['33432-1234'] } }, { cities: [], zips: ['33432'] }), null)
  })

  it('browsing needs a viewed ZIP and, when a price is asked, a median price', () => {
    const zipCounts = new Map([['33432', 4]])
    assert.match(browsingCoversArea({ zipCounts, medianPrice: 650_000 }, { cities: [], zips: ['33432'], minPrice: 500_000 }) ?? '', /Viewed 4 homes in 33432/)
    assert.equal(browsingCoversArea({ zipCounts }, { cities: [], zips: ['33432'], minPrice: 500_000 }), null)
    assert.equal(browsingCoversArea({ zipCounts, medianPrice: 2_000_000 }, { cities: [], zips: ['33432'], maxPrice: 800_000 }), null)
  })
})

describe('seller report rules', () => {
  const subject: Subject = {
    mlsNumber: 'S1',
    address: '1 Main St, Boca Raton',
    city: 'Boca Raton',
    subdivision: 'Boca Pointe',
    lat: 26.35,
    long: -80.15,
    beds: 3,
    baths: 2,
    sqft: 2000,
    waterfront: false,
  }
  const comp = (over: Partial<Comp>): Comp => ({ mlsNumber: 'C', address: 'x', status: 'Closed', beds: 3, sqft: 2000, city: 'Boca Raton', ...over })

  it('toComp reads Repliers fields', () => {
    const c = toComp({
      mlsNumber: 'A9',
      address: { streetNumber: '10', streetName: 'Palm', streetSuffix: 'Way', unitNumber: '2', city: 'Delray Beach', zip: '33444-1111', neighborhood: 'Villa' },
      details: { numBedrooms: '3', sqft: '1,800', waterfront: 'N' },
      raw: { PoolPrivateYN: 'Y', ConcessionsAmount: '5000', WaterfrontYN: true },
      map: { latitude: '26.4', longitude: '0' },
      soldDate: '2026-11-02T00:00:00Z',
      soldPrice: '500000',
      standardStatus: 'Closed',
    })
    assert.equal(c.address, '10 Palm Way #2, Delray Beach')
    assert.equal(c.zip, '33444')
    assert.equal(c.subdivision, 'Villa')
    assert.equal(c.sqft, 1800)
    assert.equal(c.pool, true)
    assert.equal(c.waterfront, true, 'raw WaterfrontYN wins')
    assert.equal(c.concessions, 5000)
    assert.equal(c.closedDate, '2026-11-02')
    assert.equal(c.long, undefined, 'zero longitude is missing')
  })

  it('tiers: core within 15% and same beds; expanded to 20% or one more bed; else out', () => {
    assert.equal(tierOf(comp({ sqft: 2250 }), subject)?.tier, 'core')
    assert.equal(tierOf(comp({ sqft: 2350 }), subject)?.tier, 'expanded')
    assert.equal(tierOf(comp({ sqft: 2500 }), subject), null)
    assert.equal(tierOf(comp({ beds: 4 }), subject)?.tier, 'expanded')
    assert.equal(tierOf(comp({ beds: 2 }), subject), null)
  })

  it('rankComps keeps subdivision first, skips the subject, and widens only when short', () => {
    const near = (id: string, over: Partial<Comp> = {}) => comp({ mlsNumber: id, lat: 26.351, long: -80.151, ...over })
    const pool = [
      comp({ mlsNumber: 'S1' }),
      near('N1'),
      near('N2'),
      near('N3', { subdivision: 'Boca Pointe' }),
      comp({ mlsNumber: 'FAR', lat: 26.6, long: -80.1 }),
    ]
    const r = rankComps(pool, subject, { radiusMi: 1, max: 10 })
    assert.deepEqual(r.map((c) => c.mlsNumber), ['N3', 'N1', 'N2'])
    assert.ok(r[0]!.flags.includes('same subdivision'))
    const short = rankComps([near('N1'), comp({ mlsNumber: 'FAR', lat: 26.6, long: -80.1 })], subject, { radiusMi: 1, max: 10 })
    assert.deepEqual(short.map((c) => c.mlsNumber), ['N1', 'FAR'])
    assert.ok(short[1]!.flags.includes('same city, outside radius'))
  })

  it('nets concessions and time-adjusts sold prices', () => {
    const now = new Date('2026-12-15T12:00:00Z')
    const [c] = rankComps(
      [comp({ mlsNumber: 'X', lat: 26.35, long: -80.15, soldPrice: 500_000, listPrice: 520_000, concessions: 10_000, closedDate: '2026-06-15' })],
      subject,
      { radiusMi: 1, max: 5, trendPerMonth: 0.01, now },
    )
    assert.equal(c!.netSoldPrice, 490_000)
    assert.ok(c!.adjustedSoldPrice! > 490_000 && c!.adjustedSoldPrice! < 490_000 * 1.07)
    assert.equal(c!.saleToList, 96.2)
  })

  it('ZIP trend needs 10 sales over 3 months and is capped at 1% a month', () => {
    const now = new Date('2026-12-15T12:00:00Z')
    const sale = (month: string, psf: number) => ({ closedDate: `2026-${month}-10`, soldPrice: psf * 1000, sqft: 1000 })
    assert.equal(zipTrendPerMonth([sale('10', 300), sale('11', 310), sale('12', 320)], now), null)
    const rising = ['07', '08', '09', '10', '11', '12'].flatMap((m, i) => [sale(m, 300 + i * 30), sale(m, 300 + i * 30)])
    assert.equal(zipTrendPerMonth(rising, now), 0.01)
    const flat = ['09', '10', '11', '12'].flatMap((m) => [sale(m, 300), sale(m, 300), sale(m, 300)])
    assert.equal(zipTrendPerMonth(flat, now), 0)
    assert.equal(timeAdjust(100_000, '2026-12-15', null, now), 100_000)
  })

  it('median, price cuts, price position, payment', () => {
    assert.equal(median([3, 1, 2, 4]), 2.5)
    assert.equal(median([]), undefined)
    assert.deepEqual(priceCutStats([{ listPrice: 90, originalPrice: 100 }, { listPrice: 100, originalPrice: 100 }]), {
      homes: 2,
      withPriceCut: 1,
      sharePct: 50,
      medianCutPct: 10,
    })
    assert.equal(pricePosition(300, [100]), null)
    assert.equal(pricePosition(306, [300, 300, 310])?.words, 'in line with the comps')
    assert.match(pricePosition(400, [300, 300, 310])?.words ?? '', /above/)
    assert.equal(monthlyPayment(400_000, 6), 2398)
    assert.equal(monthlyPayment(360_000, 0), 1000)
  })
})

describe('rate limits', () => {
  it('allows max hits a minute, then says how long to wait', () => {
    resetRateLimits()
    const t = 1_000_000
    for (let i = 0; i < 3; i++) assert.equal(hit('k', 3, t + i), 0)
    assert.equal(hit('k', 3, t + 10), 60)
    assert.equal(hit('k', 3, t + 60_001), 0)
  })

  it('heavy slots are per key', () => {
    resetRateLimits()
    for (let i = 0; i < HEAVY_PER_MINUTE; i++) takeHeavySlot({ keyId: 'a', scopes: ['read'] } as never, 'seller_report')
    assert.throws(() => takeHeavySlot({ keyId: 'a', scopes: ['read'] } as never, 'seller_report'), /Wait \d+ seconds/)
    assert.doesNotThrow(() => takeHeavySlot({ keyId: 'b', scopes: ['read'] } as never, 'seller_report'))
    resetRateLimits()
  })
})

describe('write log helpers', () => {
  it('redact hides secrets and turns ObjectIds into strings', () => {
    const id = new mongoose.Types.ObjectId()
    assert.deepEqual(redact({ _id: id, secret: 'x', keyHash: 'y', nested: { apiKey: 'z', ok: 1 }, password: null }), {
      _id: String(id),
      secret: '[hidden]',
      keyHash: '[hidden]',
      nested: { apiKey: '[hidden]', ok: 1 },
      password: null,
    })
  })

  it('shorten trims long strings and arrays', () => {
    const out = shorten({ s: 'a'.repeat(700), list: Array.from({ length: 30 }, (_, i) => i) }) as { s: string; list: unknown[] }
    assert.match(out.s, /… \(700 chars\)$/)
    assert.equal(out.list.length, 26)
  })

  it('sameDoc compares types too', () => {
    assert.equal(sameDoc({ a: 1 }, { a: 1 }), true)
    assert.equal(sameDoc({ a: 1 }, { a: '1' }), false)
    assert.equal(sameDoc(null, undefined), true)
    assert.equal(sameDoc(null, { a: 1 }), false)
  })

  it('createdIdFrom finds the new id', () => {
    const id = new mongoose.Types.ObjectId().toHexString()
    assert.equal(createdIdFrom({ area: { _id: id } }, ['area']), id)
    assert.equal(createdIdFrom({ id }), id)
    assert.equal(createdIdFrom({ _id: { $oid: id } }), id)
    assert.equal(createdIdFrom({ id: 'not-an-id' }), null)
  })

  it('defaultSummary names the target', () => {
    assert.equal(defaultSummary('update_area', { id_or_slug: 'boca' }), 'update_area (boca)')
    assert.equal(defaultSummary('x', {}), 'x')
  })
})

describe('API key scopes', () => {
  it('old keys with read keep lead access; new keys get only what they were given', () => {
    assert.deepEqual(effectiveScopes({ scopes: ['read'] }), ['read', 'leads'])
    assert.deepEqual(effectiveScopes({ scopes: ['write'] }), ['write'])
    assert.deepEqual(effectiveScopes({ scopes: ['read'], scopesVersion: SCOPES_VERSION }), ['read'])
    assert.deepEqual(effectiveScopes({ scopes: ['read', 'leads'], scopesVersion: SCOPES_VERSION }), ['read', 'leads'])
  })
})
