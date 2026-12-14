import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { repliersListings } from './instances.js'
import { runCma } from './cma.js'

const SUBJECT = { lat: 26.27, long: -80.25 }
// ~1 mile of latitude is 1/69 degree.
const mi = (m: number) => m / 69

function sale(n: number, milesNorth: number) {
  return {
    mlsNumber: `T${n}`,
    soldPrice: 600_000 + n * 1000,
    soldDate: '2026-11-01',
    address: { streetNumber: String(100 + n), streetName: 'Test', streetSuffix: 'St', city: 'Coral Springs', zip: '33071' },
    details: { sqft: '2000', numBedrooms: 3, numBathrooms: 2, style: 'Single Family Residence' },
    map: { latitude: SUBJECT.lat + mi(milesNorth), longitude: SUBJECT.long },
  }
}

describe('runCma radius ladder', () => {
  it('makes one nearest-first search and picks the first radius with enough sales', async () => {
    const calls: Array<Record<string, unknown>> = []
    const original = repliersListings.search
    repliersListings.search = (async (params: Record<string, unknown>) => {
      calls.push(params)
      // Two sales inside 1 mile, two more between 1.5 and 1.8 miles.
      return { listings: [sale(1, 0.5), sale(2, 0.9), sale(3, 1.5), sale(4, 1.8)] }
    }) as unknown as typeof repliersListings.search
    try {
      const result = await runCma({
        address: { city: 'Coral Springs' },
        details: { propertyType: 'Single Family', numBedrooms: 3, numBathrooms: 2, sqft: 2000 },
        ...SUBJECT,
      })
      assert.equal(calls.length, 1)
      assert.equal(calls[0]!.sortBy, 'distanceAsc')
      assert.equal(calls[0]!.radius, 5)
      // 0.75 mi has 1 sale, 1 mi has 2, 2 mi has all 4 -> stops at 2 miles.
      assert.equal(result.search?.radiusMiles, 2)
      assert.equal(result.comparablesUsed, 4)
    } finally {
      repliersListings.search = original
    }
  })

  it('reports a Repliers failure as COMPS_UNAVAILABLE, not NO_COMPS', async () => {
    const original = repliersListings.search
    repliersListings.search = (async () => {
      throw new Error('Repliers API error')
    }) as unknown as typeof repliersListings.search
    try {
      await assert.rejects(
        runCma({ address: { city: 'Coral Springs' }, details: { sqft: 2000 }, ...SUBJECT }),
        { message: 'COMPS_UNAVAILABLE' },
      )
    } finally {
      repliersListings.search = original
    }
  })
})
