/**
 * /listings/search asks Repliers only for the caller's fields (plus the
 * scrubber's), not photos/history/details it would drop from the response.
 */
import assert from 'node:assert/strict'
import { after, describe, it } from 'node:test'

// config.ts asserts these exist at import time; no Mongo cache pool.
process.env['MAPBOX_ACCESS_TOKEN'] ||= 'test'
process.env['REPLIERS_API_KEY'] ||= 'test'
process.env['JWT_PRIVATE_KEY'] ||= 'test'
process.env['JWT_PUBLIC_KEY'] ||= 'test'
process.env['MONGODB_URI'] = ''
process.env['APP_TENANT'] ||= 'floridahomefinder'
const { listingsService } = await import('./instances.js')

const repliersListings = (listingsService as any).repliers.listings
const originalSearch = repliersListings.search
const sent: Array<Record<string, unknown>> = []
repliersListings.search = async (params: Record<string, unknown>) => {
  sent.push(params)
  return { listings: [], count: 0, page: 1, numPages: 0, pageSize: 0 }
}
after(() => { repliersListings.search = originalSearch })

function fieldsOf(params: Record<string, unknown> | undefined): string[] {
  return String(params?.['fields'] ?? '').split(',')
}

describe('listingsService.search fieldsOnly', () => {
  it('drops photos, history and details when the caller lists fields', async () => {
    await listingsService.search({ city: ['FieldsOnlyA'], fields: 'mlsNumber,listPrice,images[1]', fieldsOnly: true } as any)
    const fields = fieldsOf(sent.at(-1))
    assert.ok(fields.includes('images[1]'))
    assert.ok(fields.includes('permissions'), 'scrubber fields stay')
    for (const heavy of ['history', 'images', 'details', 'office']) {
      assert.ok(!fields.includes(heavy), `${heavy} should not be requested`)
    }
  })

  it('keeps the full field set for internal callers', async () => {
    await listingsService.search({ city: ['FieldsOnlyB'], fields: 'mlsNumber' } as any)
    assert.ok(fieldsOf(sent.at(-1)).includes('history'))
  })

  it('does not serve a trimmed result to a caller asking for other fields', async () => {
    const before = sent.length
    await listingsService.search({ city: ['FieldsOnlyC'], fields: 'mlsNumber', fieldsOnly: true } as any)
    await listingsService.search({ city: ['FieldsOnlyC'], fields: 'mlsNumber,details.sqft', fieldsOnly: true } as any)
    assert.equal(sent.length - before, 2)
  })
})
