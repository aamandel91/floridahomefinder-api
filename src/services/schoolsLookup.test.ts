import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'

// config.ts asserts these at import; the sweep never uses them.
process.env['MAPBOX_ACCESS_TOKEN'] ||= 'test'
process.env['REPLIERS_API_KEY'] ||= 'test'
process.env['JWT_PRIVATE_KEY'] ||= 'test'
process.env['JWT_PUBLIC_KEY'] ||= 'test'

const { default: SchoolsLookupService } = await import('./schoolsLookup.js')
const { RegionalSchoolCacheModel } = await import('../models/RegionalSchoolCache.js')

type Saved = { schools: unknown[]; fetchedAt: Date } | null
let saved: Saved = null
let writes = 0
;(RegionalSchoolCacheModel as unknown as { findOne: unknown }).findOne = () => ({
  lean: async () => saved,
})
;(RegionalSchoolCacheModel as unknown as { updateOne: unknown }).updateOne = async (
  _q: unknown,
  update: { $set: { schools: unknown[]; fetchedAt: Date } },
) => {
  writes++
  saved = update.$set
}

const school = (lat: number) => ({
  name: `School ${lat}`,
  school: { schoolLevel: 'Elementary', metrics: { rankHistory: [{ year: 2025, rankStars: 4 }] } },
  map: { latitude: lat, longitude: -80.1 },
})

const sweep = (svc: InstanceType<typeof SchoolsLookupService>) =>
  (svc as unknown as { _populateRegionalCache(): Promise<void> })._populateRegionalCache()

const regional = () =>
  (SchoolsLookupService as unknown as { regionalSchools: unknown[] }).regionalSchools

beforeEach(() => {
  saved = null
  writes = 0
  ;(SchoolsLookupService as unknown as { regionalSchools: unknown[] }).regionalSchools = []
})

test('regional sweep uses the saved copy instead of calling Repliers', async () => {
  saved = { schools: [{ name: 'A', level: 'high', rating: 5, lat: 26, lng: -80 }], fetchedAt: new Date() }
  let calls = 0
  globalThis.fetch = (async () => {
    calls++
    return new Response('{}')
  }) as typeof fetch
  await sweep(new SchoolsLookupService())
  assert.equal(calls, 0)
  assert.equal(regional().length, 1)
})

test('regional sweep sends one call at a time and saves the result', async () => {
  let inFlight = 0
  let maxInFlight = 0
  let calls = 0
  globalThis.fetch = (async () => {
    calls++
    inFlight++
    maxInFlight = Math.max(maxInFlight, inFlight)
    await new Promise((r) => setTimeout(r, 1))
    inFlight--
    return new Response(JSON.stringify({ locations: [school(25 + calls / 100)] }))
  }) as typeof fetch
  const realSetTimeout = globalThis.setTimeout
  globalThis.setTimeout = ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout
  try {
    await sweep(new SchoolsLookupService())
  } finally {
    globalThis.setTimeout = realSetTimeout
  }
  assert.equal(calls, 32)
  assert.equal(maxInFlight, 1)
  assert.equal(writes, 1)
  assert.equal(regional().length, 32)
})

test('regional sweep stops on a 429 and does not re-send or save', async () => {
  let calls = 0
  globalThis.fetch = (async () => {
    calls++
    return calls === 3
      ? new Response('', { status: 429 })
      : new Response(JSON.stringify({ locations: [school(25 + calls / 100)] }))
  }) as typeof fetch
  const realSetTimeout = globalThis.setTimeout
  globalThis.setTimeout = ((fn: () => void) => realSetTimeout(fn, 0)) as typeof setTimeout
  try {
    await sweep(new SchoolsLookupService())
  } finally {
    globalThis.setTimeout = realSetTimeout
  }
  assert.equal(calls, 3)
  assert.equal(writes, 0)
  assert.equal(regional().length, 0)
})
