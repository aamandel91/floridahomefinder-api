import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eventNameFromBody, listingRefsFromBody, secretsMatch } from './repliersWebhookPayload.js'

test('listing refs come from data (one listing, a list, or a delete)', () => {
  assert.deepEqual(
    listingRefsFromBody({ data: { mlsNumber: 'A11', boardId: 175, status: 'U' }, previous: { status: 'A' } }),
    [{ mlsNumber: 'A11', boardId: 175 }],
  )
  assert.deepEqual(
    listingRefsFromBody({ data: [{ mlsNumber: 'A1', boardId: '177' }, { mlsNumber: 'A2' }, { status: 'A' }] }),
    [{ mlsNumber: 'A1', boardId: 177 }, { mlsNumber: 'A2', boardId: null }],
  )
  assert.deepEqual(listingRefsFromBody({}), [])
})

test('event name comes from hook.event, else the subscription', () => {
  assert.equal(eventNameFromBody({ hook: { event: 'listing.deleted' } }, 'listing.updated'), 'listing.deleted')
  assert.equal(eventNameFromBody({ data: {} }, 'listing.created'), 'listing.created')
})

test('secrets compare exactly', () => {
  assert.equal(secretsMatch('abc123', 'abc123'), true)
  assert.equal(secretsMatch('abc123', 'abc124'), false)
  assert.equal(secretsMatch('abc', 'abc123'), false)
})
