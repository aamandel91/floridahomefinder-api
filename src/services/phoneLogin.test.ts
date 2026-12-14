import { test } from 'node:test'
import assert from 'node:assert/strict'
import { phoneMatchesPassword } from './phoneLogin.js'

test('phone works as the password in any format', () => {
  assert.equal(phoneMatchesPassword('+19545550123', '(954) 555-0123'), true)
  assert.equal(phoneMatchesPassword('954-555-0123', '+1 954 555 0123'), true)
  assert.equal(phoneMatchesPassword('9545550123', '9545550123'), true)
})

test('wrong, short or missing phone never matches', () => {
  assert.equal(phoneMatchesPassword('9545550123', '9545550124'), false)
  assert.equal(phoneMatchesPassword('9545550123', '5550123'), false)
  assert.equal(phoneMatchesPassword(undefined, '9545550123'), false)
  assert.equal(phoneMatchesPassword('', ''), false)
  assert.equal(phoneMatchesPassword('555', '555'), false)
})
