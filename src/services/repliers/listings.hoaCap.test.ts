import assert from 'node:assert/strict'
import { test } from 'node:test'

// config.ts asserts these exist at import time.
process.env['MAPBOX_ACCESS_TOKEN'] ||= 'test'
process.env['REPLIERS_API_KEY'] ||= 'test'
process.env['JWT_PRIVATE_KEY'] ||= 'test'
process.env['JWT_PUBLIC_KEY'] ||= 'test'
process.env['MONGODB_URI'] = ''
process.env['APP_TENANT'] ||= 'floridahomefinder'
const { default: RepliersListings } = await import('./listings.js')

const config = {
  repliers: { api_key: 'k', base_url: 'http://x', timeout_ms: 1, limit: 10, interval: 1 },
} as any

const stub = () => {
  const calls: Array<{ method: string; query: any; body: any }> = []
  const svc = new RepliersListings(config)
  ;(svc as any).request = async (method: string, _path: string, query: any, body: any) => {
    calls.push({ method, query, body })
    const noFee = query.maxMaintenanceFee === 0
    return noFee
      ? { count: 3, listings: [{ mlsNumber: 'a', listPrice: 900 }, { mlsNumber: 'b', listPrice: 100 }] }
      : { count: 2, listings: [{ mlsNumber: 'x', listPrice: 500 }] }
  }
  return { svc, calls }
}

test('Max HOA $100 searches no-fee homes and fee homes and merges them', async () => {
  const { svc, calls } = stub()
  const res: any = await svc.search({
    maxMaintenanceFee: 100,
    city: 'Weston',
    sortBy: 'listPriceDesc',
    resultsPerPage: 20,
  } as any)
  assert.equal(calls.length, 2)
  const none = calls.find((c) => c.query.maxMaintenanceFee === 0)!
  const fee = calls.find((c) => c.query.maxMaintenanceFee === undefined)!
  assert.equal(none.query['raw.AssociationYN'], 'not:true')
  assert.equal(none.query.city, 'Weston')
  assert.equal(fee.method, 'POST')
  assert.equal(fee.body.queries.length, 4)
  assert.equal(res.count, 5)
  assert.deepEqual(res.listings.map((l: any) => l.mlsNumber), ['a', 'x', 'b'])
})

test('No HOA stays one search', async () => {
  const { svc, calls } = stub()
  await svc.search({ maxMaintenanceFee: 0 } as any)
  assert.equal(calls.length, 1)
})
