import { test } from 'node:test'
import assert from 'node:assert/strict'

import { signState, verifyState } from './gscOAuth.js'

test('state: valid until it expires, never with another key or a changed signature', () => {
  const now = 1_000_000
  const s = signState(now, 'k1')
  assert.equal(verifyState(s, now + 60_000, 'k1'), true)
  assert.equal(verifyState(s, now + 16 * 60_000, 'k1'), false)
  assert.equal(verifyState(s, now, 'k2'), false)
  assert.equal(verifyState(s.slice(0, -2) + 'xx', now, 'k1'), false)
  assert.equal(verifyState('', now, 'k1'), false)
})
