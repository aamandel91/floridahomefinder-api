/**
 * HTTP regression for the listing sitemap and the search inquiry cap that
 * sits on the same router.
 *
 * Run: node --import tsx/esm --import ./src/routes/listings.sitemap.env.ts --test src/routes/listings.sitemap.test.ts
 */
import assert from 'node:assert/strict'
import { createServer, type Server } from 'node:http'
import { after, before, describe, it } from 'node:test'
import express from 'express'
import listingsRouter from './listings.js'
import { repliersListings } from '../services/instances.js'
import { collectSoldRows, resetListingSitemapPlanCache } from '../services/listingSitemap.js'
import { getElasticsearchClient } from '../providers/elasticsearch.js'
import { tenant } from '../config/tenant.config.js'
import { CURRENT_INQUIRY_MAX_RESULTS, SOLD_INQUIRY_MAX_RESULTS } from '../services/scrubber/soldGate.js'

const BOARD = 901
type SearchParams = Record<string, unknown>
const calls: SearchParams[] = []

const originalSearch = repliersListings.search.bind(repliersListings)

function address(streetNumber: string, streetName: string) {
  return {
    streetNumber,
    streetName,
    streetSuffix: 'St',
    city: 'Miami',
    state: 'FL',
    zip: '33101',
  }
}

function listing(partial: Record<string, unknown>) {
  return {
    updatedOn: '2026-10-01T12:00:00.000Z',
    standardStatus: 'Active',
    status: 'A',
    images: ['img/one.jpg'],
    permissions: {
      displayPublic: 'Y',
      displayAddressOnInternet: 'Y',
      displayInternetEntireListing: 'Y',
    },
    address: address('10', 'Main'),
    ...partial,
  }
}

const INVENTORY = 1200

function pageListings(pageNum: number, size: number) {
  const start = (pageNum - 1) * size
  const count = Math.max(0, Math.min(size, INVENTORY - start))
  const listings = Array.from({ length: count }, (_, i) => {
    const n = start + i
    return listing({
      mlsNumber: `G${n}`,
      images: [`img/${n}.jpg`],
      address: address(String(2000 + n), 'Oak'),
    })
  })
  const override = (index: number, partial: Record<string, unknown>) => {
    if (index >= 0 && index < listings.length) listings[index] = listing(partial)
  }
  if (pageNum === 1) {
    override(0, {
      mlsNumber: 'HIDE',
      permissions: {
        displayPublic: 'N',
        displayAddressOnInternet: 'Y',
        displayInternetEntireListing: 'Y',
      },
    })
    override(1, {
      mlsNumber: 'OPT-OUT',
      permissions: {
        displayPublic: 'Y',
        displayAddressOnInternet: 'Y',
        displayInternetEntireListing: 'N',
      },
    })
    override(2, {
      mlsNumber: 'SOON',
      standardStatus: 'Coming Soon',
      updatedOn: '2026-09-01T00:00:00.000Z',
      images: ['img/soon.jpg'],
      address: address('50', 'Shared'),
    })
    override(3, {
      mlsNumber: 'OK',
      images: ['img/one.jpg', '', 'img/two.jpg', 4],
      address: address('10', 'Main'),
    })
  }
  if (pageNum === 2) {
    override(0, {
      mlsNumber: 'LIVE',
      standardStatus: 'Active',
      updatedOn: '2026-01-01T00:00:00.000Z',
      images: ['img/live.jpg'],
      address: address('50', 'Shared'),
    })
    override(1, {
      mlsNumber: 'SECRET',
      updatedOn: '2026-02-02T00:00:00.000Z',
      images: ['img/secret.jpg'],
      permissions: {
        displayPublic: 'Y',
        displayAddressOnInternet: 'N',
        displayInternetEntireListing: 'Y',
      },
      address: address('1', 'Hidden'),
    })
  }
  return listings
}

repliersListings.search = (async (params: SearchParams) => {
  calls.push(params)
  const boardId = Array.isArray(params['boardId']) ? params['boardId'][0] : params['boardId']
  if (boardId !== BOARD) {
    return { count: 0, listings: [], aggregates: {} }
  }

  if (params['aggregates'] === 'address.city') {
    return {
      count: 1200,
      aggregates: { address: { city: { Miami: 700, 'Boca Raton': 500 } } },
    }
  }
  if (typeof params['aggregates'] === 'string') {
    return { count: 0, aggregates: { address: { zip: {} } } }
  }
  if (params['listings'] === false) {
    return { count: INVENTORY, listings: [] }
  }

  const pageNum = Number(params['pageNum'] || 1)
  const size = Number(params['resultsPerPage'] || 500)
  const sold = Array.isArray(params['standardStatus']) && params['standardStatus'].includes('Closed')
  const rows = pageListings(pageNum, size)
  return {
    count: INVENTORY,
    page: pageNum,
    pageSize: size,
    numPages: Math.ceil(INVENTORY / size),
    listings: sold
      ? // Most closed sales come back displayPublic N from the MLS.
        rows.map((r) => ({
          ...r,
          standardStatus: 'Closed',
          status: 'U',
          soldDate: '2026-03-10',
          permissions: { ...(r.permissions as Record<string, string>), displayPublic: 'N' },
        }))
      : rows,
  }
}) as typeof repliersListings.search

let server: Server
// The walk now reads one page at a time; with no Mongo here, the club tenant's
// scope lookup would wait 10 s on every page, so walk as the all-listings site.
const originalListingFilter = tenant.siteScope.listingFilter

async function get(path: string): Promise<{ status: number; body: any }> {
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('test server has no port')
  const res = await fetch(`http://127.0.0.1:${address.port}${path}`)
  const body = await res.json()
  return { status: res.status, body }
}

describe('listings sitemap and search regression', () => {
  before(async () => {
    tenant.siteScope.listingFilter = 'all'
    resetListingSitemapPlanCache()
    const app = express()
    app.use('/listings', listingsRouter)
    app.use((err: { status?: number; message?: string }, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
      res.status(err.status || 500).json({ message: err.message || 'error' })
    })
    server = createServer(app)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  })

  after(async () => {
    repliersListings.search = originalSearch
    tenant.siteScope.listingFilter = originalListingFilter
    resetListingSitemapPlanCache()
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()))
    })
    await getElasticsearchClient().close()
  })

  it('counts sitemap URLs from the filtered query, not the 2,500 inquiry cap', async () => {
    calls.length = 0
    resetListingSitemapPlanCache()
    const { status, body } = await get(`/listings/sitemap?meta=1&limit=500&boardId=${BOARD}`)
    assert.equal(status, 200)
    assert.equal(body.total, INVENTORY)
    assert.equal(body.pages, 3)
    assert.deepEqual(body.entries, [])
    assert.ok(body.total !== 2500)
    assert.ok(calls.some((call) => call['aggregates'] === 'address.city'))
    assert.ok(calls.every((call) => call['listings'] !== true))
    assert.ok(
      calls.every(
        (call) =>
          call['displayPublic'] === 'Y' &&
          call['displayInternetEntireListing'] === 'Y' &&
          call['displayAddressOnInternet'] === 'Y' &&
          call['minStreetNumber'] === 1 &&
          Array.isArray(call['type']) &&
          call['type'][0] === 'sale',
      ),
    )
  })

  it('reads 100-row Repliers pages, drops withheld rows, and keeps the active listing', async () => {
    calls.length = 0
    resetListingSitemapPlanCache()
    // Pages are slices of one stable-sorted, globally deduped inventory:
    // fetch all three first, then assert across the whole sitemap.
    // The first read only starts the background walk (503 + Retry-After);
    // poll until the walk has finished.
    const first = await get(`/listings/sitemap?page=1&limit=500&boardId=${BOARD}`)
    assert.equal(first.status, 503)
    for (let i = 0; i < 100; i++) {
      await new Promise((resolve) => setTimeout(resolve, 200))
      if ((await get(`/listings/sitemap?page=1&limit=500&boardId=${BOARD}`)).status === 200) break
    }
    const bodies: any[] = []
    for (const page of [1, 2, 3]) {
      const res = await get(`/listings/sitemap?page=${page}&limit=500&boardId=${BOARD}`)
      assert.equal(res.status, 200)
      bodies.push(res.body)
    }
    const body = bodies[0]
    assert.equal(body.pages, 3)
    // 1,200 raw rows, minus displayPublic=N, internet opt-out, the
    // hidden-address listing, and the Coming Soon twin = 1,196 URLs, packed
    // densely (not 496 on page 1 as under per-window dedupe).
    assert.equal(body.total, 1196)
    assert.deepEqual(bodies.map((b) => b.entries.length), [500, 500, 196])

    const all = bodies.flatMap((b) => b.entries)
    const mls = all.map((entry: { mlsNumber: string }) => entry.mlsNumber)
    assert.equal(mls.includes('HIDE'), false)
    assert.equal(mls.includes('OPT-OUT'), false)
    assert.equal(mls.includes('SOON'), false)
    assert.equal(mls.includes('LIVE'), true)
    assert.equal(mls.includes('OK'), true)
    // Hidden-address: /listing/SECRET would redirect to the noindex
    // /property/SECRET, so it must not be emitted at all.
    assert.equal(mls.includes('SECRET'), false)
    assert.equal(all.some((entry: { hideAddress: boolean }) => entry.hideAddress), false)

    const visible = all.find((entry: { mlsNumber: string }) => entry.mlsNumber === 'OK')
    assert.deepEqual(visible.images, ['img/one.jpg', 'img/two.jpg'])
    assert.equal(visible.hideAddress, false)
    assert.equal(visible.address.streetNumber, '10')

    const live = all.find((entry: { mlsNumber: string }) => entry.mlsNumber === 'LIVE')
    assert.deepEqual(live.images, ['img/live.jpg'])

    // One inventory walk (12 x 100-row pages), shared by all sitemap pages.
    const pageFetches = calls.filter((call) => call['listings'] === true)
    assert.deepEqual(
      pageFetches.map((call) => Number(call['pageNum'])).sort((a, b) => a - b),
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    )
    assert.ok(pageFetches.every((call) => call['resultsPerPage'] === 100))
    assert.ok(pageFetches.every((call) => call['sortBy'] === 'createdOnAsc'))
    assert.deepEqual(pageFetches[0]?.['standardStatus'], ['Active', 'Coming Soon'])
    assert.equal(String(pageFetches[0]?.['fields']).includes('images[5]'), true)
    assert.deepEqual(
      [...(pageFetches[0]?.['city'] as string[])].sort(),
      ['Boca Raton', 'Miami'],
    )

    // No slug repeats across pages, and re-requesting a page (served from
    // the cached inventory, no new upstream calls) returns identical rows.
    const keys = new Set<string>()
    for (const entry of all) {
      const key = `${entry.address.streetNumber}|${entry.address.streetName}|${entry.address.zip}`
      assert.equal(keys.has(key), false)
      keys.add(key)
    }
    assert.equal(keys.size, all.length)
    calls.length = 0
    const again = await get(`/listings/sitemap?page=1&limit=500&boardId=${BOARD}`)
    assert.deepEqual(again.body, body)
    assert.equal(calls.filter((call) => call['listings'] === true).length, 0)
  })

  it('does not advertise a sitemap page past the packed inventory', async () => {
    const { status, body } = await get(`/listings/sitemap?page=9&limit=500&boardId=${BOARD}`)
    assert.equal(status, 200)
    assert.equal(body.pages, 3)
    assert.equal(body.total, 1196)
    assert.deepEqual(body.entries, [])
  })

  it('still caps active listing search at 2,500 before calling Repliers', async () => {
    calls.length = 0
    const { status, body } = await get(
      `/listings/search?pageNum=6&resultsPerPage=500&boardId=${BOARD}`,
    )
    assert.equal(status, 200)
    assert.equal(body.truncated, true)
    assert.equal(body.count, CURRENT_INQUIRY_MAX_RESULTS)
    assert.deepEqual(body.listings, [])
    assert.equal(calls.length, 0)
  })

  it('still caps sold listing search at 500 before calling Repliers', async () => {
    calls.length = 0
    const { status, body } = await get(
      `/listings/search?standardStatus=Closed&pageNum=2&resultsPerPage=500&boardId=${BOARD}`,
    )
    assert.equal(status, 200)
    assert.equal(body.truncated, true)
    assert.equal(body.count, SOLD_INQUIRY_MAX_RESULTS)
    assert.deepEqual(body.listings, [])
    assert.equal(calls.length, 0)
  })

  it('sold walk keeps sales the MLS marks displayPublic N (2 in 3 sales)', async () => {
    calls.length = 0
    const rows = await collectSoldRows([BOARD], '2026-03-01', '2026-03-31')
    // 1,200 rows minus the hidden-address one and two address twins.
    assert.ok(rows.length >= 1196, `only ${rows.length} sold rows kept`)
    const pages = calls.filter((call) => call['listings'] === true)
    assert.ok(pages.length > 0)
    assert.ok(pages.every((call) => call['displayPublic'] === undefined && call['displayAddressOnInternet'] === 'Y'))
  })
})
