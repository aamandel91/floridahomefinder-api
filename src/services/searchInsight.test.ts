import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildInsightProfile,
  insightChanges,
  insightSummary,
  listingFacts,
  type ListingFacts,
} from './searchInsight.js'

const now = new Date('2026-12-13T12:00:00Z')
const daysAgo = (d: number) => new Date(now.getTime() - d * 86400000)

function facts(rows: ListingFacts[]) {
  return new Map(rows.map((r) => [r.mlsNumber, r]))
}

const boca: ListingFacts[] = [
  { mlsNumber: 'A1', city: 'Boca Raton', price: 650000, beds: 3, kind: 'house', pool: true },
  { mlsNumber: 'A2', city: 'Boca Raton', price: 700000, beds: 3, kind: 'house', pool: true },
  { mlsNumber: 'A3', city: 'Boca Raton', price: 750000, beds: 3, kind: 'house', pool: false },
  { mlsNumber: 'A4', city: 'Delray Beach', price: 800000, beds: 4, kind: 'house', pool: true },
]

test('listingFacts reads city, price, beds, kind and flags', () => {
  const f = listingFacts({
    mlsNumber: 'X',
    listPrice: 500000,
    address: { city: 'Boca Raton' },
    details: { numBedrooms: 2, propertyType: 'Condo/Co-op' },
    raw: { PoolPrivateYN: true, WaterfrontYN: 'false' },
  })
  assert.deepEqual(f, { mlsNumber: 'X', city: 'Boca Raton', price: 500000, beds: 2, kind: 'condo', pool: true, waterfront: false })
})

test('needs 3 homes before it says anything', () => {
  const p = buildInsightProfile([{ mlsNumber: 'A1', at: now }, { mlsNumber: 'A2', at: now }], facts(boca), [], now)
  assert.equal(p, null)
})

test('profile and summary read like an agent note', () => {
  const p = buildInsightProfile(boca.map((b) => ({ mlsNumber: b.mlsNumber, at: daysAgo(1) })), facts(boca), [], now)!
  assert.equal(p.cities[0].name, 'Boca Raton')
  assert.equal(p.kind, 'house')
  assert.equal(p.beds, 3)
  assert.equal(p.pool, true)
  const text = insightSummary(p)
  assert.match(text, /Looking at 3-bed single family homes in Boca Raton \(75%\) and Delray Beach, mostly \$650K to \$750K\./)
  assert.match(text, /Based on 4 homes viewed in the last 90 days\./)
})

test('favorites outweigh views and old views fade', () => {
  const rows: ListingFacts[] = [
    ...boca,
    { mlsNumber: 'J1', city: 'Jupiter', price: 1500000, beds: 4, kind: 'house' },
  ]
  const signals = [
    ...boca.map((b) => ({ mlsNumber: b.mlsNumber, at: daysAgo(80) })),
    { mlsNumber: 'J1', at: daysAgo(0), favorite: true },
  ]
  const p = buildInsightProfile(signals, facts(rows), [], now)!
  assert.equal(p.cities[0].name, 'Jupiter')
  assert.equal(p.favorites, 1)
})

test('changes: area, price, saved search; nothing when the same', () => {
  const a = buildInsightProfile(boca.map((b) => ({ mlsNumber: b.mlsNumber, at: now })), facts(boca), [], now)!
  assert.deepEqual(insightChanges(a, a), [])
  const b = {
    ...a,
    cities: [{ name: 'Delray Beach', share: 0.7 }],
    priceLow: 900000,
    priceHigh: 1000000,
    searches: ['Condos in Delray Beach'],
  }
  const out = insightChanges(a, b)
  assert.ok(out.includes('Now looking mostly in Delray Beach (was Boca Raton).'))
  assert.ok(out.some((l) => l.startsWith('Price range moved up')))
  assert.ok(out.includes('New saved search: Condos in Delray Beach.'))
})
