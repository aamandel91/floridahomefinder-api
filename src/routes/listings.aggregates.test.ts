/**
 * GET /listings/aggregates: repeated city/boardId values and the 1-hour cache.
 *
 * Run: node --import tsx/esm --import ./src/routes/listings.sitemap.env.ts --test src/routes/listings.aggregates.test.ts
 */
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { after, before, describe, it } from 'node:test'
import express from 'express'
import listingsRouter from './listings.js'
import { repliersListings } from '../services/instances.js'
import { getElasticsearchClient } from '../providers/elasticsearch.js'

type SearchParams = Record<string, unknown>
const calls: SearchParams[] = []
const originalSearch = repliersListings.search.bind(repliersListings)

repliersListings.search = (async (params: SearchParams) => {
  calls.push(params)
  return { count: 3, listings: [], aggregates: { address: { zip: { '33431': 2, '33432': 1 } } } }
}) as unknown as typeof repliersListings.search

let server: Server

async function get(path: string) {
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('test server has no port')
  const res = await fetch(`http://127.0.0.1:${address.port}${path}`)
  return { status: res.status, cacheControl: res.headers.get('cache-control'), body: await res.json() }
}

describe('GET /listings/aggregates', () => {
  before(async () => {
    const app = express()
    app.use('/listings', listingsRouter)
    server = createServer(app)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  })

  after(async () => {
    repliersListings.search = originalSearch
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()))
    })
    await getElasticsearchClient().close()
  })

  it('sends every city and board in one call, then serves repeats from cache', async () => {
    calls.length = 0
    const path = '/listings/aggregates?aggregates=address.zip&city=Boca%20Raton&city=Delray%20Beach&boardId=175&boardId=177'
    const first = await get(path)
    assert.equal(first.status, 200)
    assert.deepEqual(first.body, { aggregates: { address: { zip: { '33431': 2, '33432': 1 } } } })
    assert.equal(first.cacheControl, 'public, max-age=3600')
    assert.equal(calls.length, 1)
    assert.deepEqual(calls[0]!['city'], ['Boca Raton', 'Delray Beach'])
    assert.deepEqual(calls[0]!['boardId'], [175, 177])
    assert.equal(calls[0]!['listings'], false)

    // Same cities in another order: cache hit, no second Repliers call.
    const second = await get(
      '/listings/aggregates?aggregates=address.zip&city=Delray%20Beach&city=Boca%20Raton&boardId=175&boardId=177'
    )
    assert.deepEqual(second.body, first.body)
    assert.equal(calls.length, 1)
  })
})
