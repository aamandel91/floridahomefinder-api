import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ElasticsearchListingsService } from './listings.js'

test('ES listing doc keeps every photo and the MLS photo count', () => {
  const svc = new ElasticsearchListingsService({} as never)
  const images = Array.from({ length: 37 }, (_, i) => `sef/IMG-X_${i}.jpg`)
  const doc = (svc as unknown as {
    toDoc: (l: unknown, b: number, s: string) => Record<string, unknown>
  }).toDoc(
    { mlsNumber: 'X1', images, photoCount: 37, address: {}, map: {} },
    177,
    'x-slug',
  )
  assert.equal((doc['images'] as string[]).length, 37)
  assert.equal(doc['photoCount'], 37)
})

test('listingDocHash ignores the copy time but sees any listing change', async () => {
  const { listingDocHash } = await import('./listings.js')
  const base = { slug: 'a', listPrice: 500000, syncedAt: '2026-12-17T10:00:00Z' }
  assert.equal(listingDocHash(base), listingDocHash({ ...base, syncedAt: '2026-12-17T11:00:00Z' }))
  assert.notEqual(listingDocHash(base), listingDocHash({ ...base, listPrice: 490000 }))
})

test('bulkUpsert skips listings whose stored doc is unchanged', async () => {
  const listing = (mls: string, price: number) => ({
    mlsNumber: mls, boardId: 175, listPrice: price, status: 'A', type: 'Sale', class: 'ResidentialProperty',
    address: { streetNumber: '1', streetName: 'Main', streetSuffix: 'St', city: 'Boca Raton', state: 'FL', zip: '33431' },
    map: {}, details: {},
  })
  const stored = new Map<string, string>()
  let written: string[] = []
  const svc = new ElasticsearchListingsService({} as never) as unknown as {
    isAvailable: () => Promise<boolean>
    client: unknown
    bulkUpsert: (l: unknown[]) => Promise<{ indexed: number; skipped: number; unchanged: number }>
  }
  svc.isAvailable = async () => true
  svc.client = {
    mget: async ({ ids }: { ids: string[] }) => ({
      docs: ids.map((id) => (stored.has(id)
        ? { _id: id, found: true, _source: { docHash: stored.get(id) } }
        : { _id: id, found: false })),
    }),
    bulk: async ({ operations }: { operations: Array<Record<string, unknown>> }) => {
      written = []
      for (let i = 0; i < operations.length; i += 2) {
        const id = String((operations[i]['index'] as { _id: string })._id)
        written.push(id)
        stored.set(id, String(operations[i + 1]['docHash']))
      }
      return { items: written.map(() => ({ index: {} })) }
    },
  }

  const first = await svc.bulkUpsert([listing('A1', 500000), listing('A2', 600000)])
  assert.deepEqual([first.indexed, first.unchanged], [2, 0])

  written = []
  const again = await svc.bulkUpsert([listing('A1', 500000), listing('A2', 600000)])
  assert.deepEqual([again.indexed, again.unchanged], [0, 2])
  assert.deepEqual(written, [])

  const priceCut = await svc.bulkUpsert([listing('A1', 500000), listing('A2', 590000)])
  assert.deepEqual([priceCut.indexed, priceCut.unchanged], [1, 1])
  assert.deepEqual(written, ['A2-175'])
})
