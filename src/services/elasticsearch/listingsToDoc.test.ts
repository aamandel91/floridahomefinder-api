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
