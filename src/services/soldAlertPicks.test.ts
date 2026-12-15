import assert from 'node:assert/strict'

import {
  areaKey,
  closingDate,
  homeDetails,
  isHomeSale,
  mergeSent,
  MAX_SENT_KEPT,
  parseSoldAlertArea,
  pickNewSales,
  soldSubject,
  type SoldHome,
} from './soldAlertPicks.js'

const now = new Date('2026-12-14T11:30:00Z')
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000)
const home = (mlsNumber: string, closed: number): SoldHome => ({
  mlsNumber,
  soldPrice: 500_000,
  closedAt: daysAgo(closed),
  addressLine: '1 Main St',
  cityLine: 'Weston, FL',
})

// ─── Sign-up body ───────────────────────────────────────────────
assert.deepEqual(parseSoldAlertArea({ kind: 'city', city: ' Weston ' }), { kind: 'city', city: 'Weston' })
assert.deepEqual(parseSoldAlertArea({ kind: 'zip', zip: '33326' }), { kind: 'zip', zip: '33326' })
assert.deepEqual(parseSoldAlertArea({ kind: 'zip', zip: '33326', city: 'Weston' }), { kind: 'zip', zip: '33326', city: 'Weston' })
assert.equal(parseSoldAlertArea({ kind: 'zip', zip: '3332' }), null)
assert.deepEqual(parseSoldAlertArea({ kind: 'neighborhood', citySlug: 'boca-raton', slug: 'boca-square' }), {
  kind: 'neighborhood',
  citySlug: 'boca-raton',
  slug: 'boca-square',
})
assert.equal(parseSoldAlertArea({ kind: 'neighborhood', citySlug: 'Boca Raton', slug: 'x' }), null)
assert.equal(parseSoldAlertArea({ kind: 'county', city: 'Broward' }), null)
assert.equal(parseSoldAlertArea(null), null)

// ─── One sign-up per area, city case ignored ────────────────────
assert.equal(areaKey({ kind: 'city', city: 'Boca Raton' }), areaKey({ kind: 'city', city: 'boca raton' }))
assert.equal(areaKey({ kind: 'zip', zip: '33326' }), 'zip:33326')
assert.equal(areaKey({ kind: 'neighborhood', citySlug: 'weston', slug: 'savanna' }), 'neighborhood:weston/savanna')

// ─── Homes only ─────────────────────────────────────────────────
assert.equal(isHomeSale({ type: 'Sale', details: { propertyType: 'Residential' } }), true)
assert.equal(isHomeSale({ type: 'Sale', details: { propertyType: 'Residential Income' } }), true)
assert.equal(isHomeSale({ type: 'Sale', details: { propertyType: 'Commercial Sale' } }), false)
assert.equal(isHomeSale({ type: 'Sale', details: { propertyType: 'Land' } }), false)
assert.equal(isHomeSale({ type: 'Lease', details: { propertyType: 'Residential' } }), false)

// ─── Closing date wins over board 175's contract-day soldDate ───
assert.equal(
  closingDate({ soldDate: '2026-11-20T00:00:00.000-00:00', timestamps: { closedDate: '2026-12-02T00:00:00.000-00:00' } })?.toISOString(),
  '2026-12-02T00:00:00.000Z',
)
assert.equal(closingDate({ soldDate: '2026-12-01T00:00:00.000-00:00' })?.toISOString(), '2026-12-01T00:00:00.000Z')
assert.equal(closingDate({}), null)

// ─── First email: last 7 days only, newest first ────────────────
const homes = [home('A', 2), home('B', 6), home('C', 10), home('D', 40)]
assert.deepEqual(
  pickNewSales({ sentMls: [] }, homes, now).map((h) => h.mlsNumber),
  ['A', 'B'],
)
// Later emails: anything in the last 30 days not sent yet (late feed arrivals).
assert.deepEqual(
  pickNewSales({ lastSentAt: daysAgo(7), sentMls: ['A'] }, homes, now).map((h) => h.mlsNumber),
  ['B', 'C'],
)
assert.deepEqual(pickNewSales({ lastSentAt: daysAgo(7), sentMls: ['A', 'B', 'C'] }, homes, now), [])

// ─── Sent list keeps the newest, no repeats ─────────────────────
assert.deepEqual(mergeSent(['A', 'B'], ['B', 'C']), ['A', 'B', 'C'])
const many = Array.from({ length: MAX_SENT_KEPT }, (_, i) => `M${i}`)
const merged = mergeSent(many, ['NEW'])
assert.equal(merged.length, MAX_SENT_KEPT)
assert.equal(merged[0], 'M1')
assert.equal(merged.at(-1), 'NEW')

// ─── Copy ───────────────────────────────────────────────────────
assert.equal(
  homeDetails({ ...home('A', 1), beds: 3, baths: 2, sqft: 1500 }),
  '3 Beds · 2 Baths · 1,500 Sq Ft · $333/Sq Ft',
)
assert.equal(homeDetails({ ...home('A', 1), beds: 1 }), '1 Bed')
assert.equal(soldSubject('Weston', 1), 'A home just sold in Weston')
assert.equal(soldSubject('33326', 4), '4 homes just sold in 33326')
