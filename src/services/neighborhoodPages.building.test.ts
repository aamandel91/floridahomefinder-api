import './reverseProspecting.env.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_CONDO_BUILDING_PAGES_SETTINGS as B,
  DEFAULT_NEIGHBORHOOD_PAGES_SETTINGS as N,
  isPublic,
  looksLikeBuilding,
  meetsBuildingFloor,
  meetsFloors,
  statsFor,
} from './neighborhoodPages.js'
import type { INeighborhoodPage } from '../models/NeighborhoodPage.js'

test('building floor: median must be over $500,000 with at least 5 sales (Andy 2026-12-16)', () => {
  assert.equal(B.minMedianPrice, 500_000)
  assert.equal(B.months, 24)
  assert.equal(meetsBuildingFloor({ medianSoldPriceLong: 505_000, soldCountLong: 5 }, B), true)
  assert.equal(meetsBuildingFloor({ medianSoldPriceLong: 500_000, soldCountLong: 20 }, B), false)
  assert.equal(meetsBuildingFloor({ medianSoldPriceLong: 2_000_000, soldCountLong: 4 }, B), false)
  assert.equal(meetsBuildingFloor({ medianSoldPriceLong: null, soldCountLong: 9 }, B), false)
})

test('a building is judged by the building floor, a neighborhood by its own', () => {
  const page = { medianSoldPrice12m: 400_000, activeCount: 10, medianSoldPriceLong: 400_000, soldCountLong: 30 }
  assert.equal(meetsFloors({ ...page, kind: 'neighborhood' }, N, B), true)
  assert.equal(meetsFloors({ ...page, kind: 'building' }, N, B), false)
  // Old pages saved before kinds existed are neighborhoods.
  assert.equal(meetsFloors(page, N, B), true)
})

test('a building under the floor is not public even when approved', () => {
  const base = { status: 'approved', medianSoldPriceLong: 450_000, soldCountLong: 12 } as INeighborhoodPage
  assert.equal(isPublic({ ...base, kind: 'building' }, B), false)
  // Old Sierra condo pages are built whatever their price.
  assert.equal(isPublic({ ...base, kind: 'building', legacySierra: true }, B), true)
  assert.equal(isPublic({ ...base, kind: 'building', medianSoldPriceLong: 900_000 }, B), true)
  assert.equal(isPublic({ ...base, kind: 'neighborhood' }, B), true)
  assert.equal(isPublic({ ...base, kind: 'building', medianSoldPriceLong: 900_000, status: 'suggested' }, B), false)
})

test('mostly-condo sales are suggested as a building', () => {
  assert.equal(looksLikeBuilding(8, 10), true)
  assert.equal(looksLikeBuilding(5, 10), true)
  assert.equal(looksLikeBuilding(4, 10), false)
  assert.equal(looksLikeBuilding(0, 0), false)
  // The sold index only keeps public sales, so Repliers can count more.
  assert.equal(looksLikeBuilding(6, 3), true)
})

test('stats split the 12-month and long windows', () => {
  const sold = new Map([
    [
      'BRISTOL TOWER CONDO',
      [
        { price: 1_000_000, date: '2026-10-01' },
        { price: 2_000_000, date: '2025-06-01' },
        { price: 3_000_000, date: '2025-02-01' },
      ],
    ],
  ])
  const s = statsFor(
    ['BRISTOL TOWER CONDO'],
    { 'BRISTOL TOWER CONDO': 4 },
    sold,
    { 'BRISTOL TOWER CONDO': 3 },
    '2025-12-16',
  )
  assert.deepEqual(s, {
    activeCount: 4,
    soldCount12m: 1,
    medianSoldPrice12m: 1_000_000,
    soldCountLong: 3,
    medianSoldPriceLong: 2_000_000,
    condoSalesLong: 3,
  })
})

test('old Sierra condo pages keep their old address and are all listed', async () => {
  const { LEGACY_SIERRA_CONDO_PAGES } = await import('../config/legacySierraCondoPages.js')
  assert.equal(LEGACY_SIERRA_CONDO_PAGES.length, 67)
  for (const p of LEGACY_SIERRA_CONDO_PAGES) assert.match(p.slug, /^[a-z0-9-]+-condo$/)
  const oasis = LEGACY_SIERRA_CONDO_PAGES.find((p) => p.citySlug === 'miami' && p.slug === 'oasis-condo')
  assert.ok(oasis && oasis.mlsNames.length > 0)
})

test('MLS names match without regard to capitals, each spelling counted once', () => {
  // Repliers aggregates send "Heron Bay Two"; listings and sales say "HERON BAY TWO" (live 2026-12-17).
  const sold = new Map([
    ['HERON BAY TWO', [{ price: 900_000, date: '2026-10-01' }]],
    ['Heron Bay Two', [{ price: 700_000, date: '2026-09-01' }]],
  ])
  const stats = statsFor(['Heron Bay Two', 'HERON BAY TWO'], { 'Heron Bay Two': 2 }, sold, {}, '2026-01-01')
  assert.equal(stats.activeCount, 2)
  assert.equal(stats.soldCount12m, 2)
  assert.equal(stats.medianSoldPrice12m, 800_000)
})
