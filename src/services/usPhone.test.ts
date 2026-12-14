import { test } from 'node:test'
import assert from 'node:assert/strict'

import { isValidUsPhone } from './usPhone.js'

test('accepts US numbers in common formats', () => {
  for (const v of ['(954) 280-5673', '954-280-5673', '9542805673', '+1 954 280 5673', '1 (561) 412-3456']) {
    assert.equal(isValidUsPhone(v), true, v)
  }
})

test('rejects fake, foreign, Canadian, toll-free and junk numbers', () => {
  for (const v of ['', '954-280', '(123) 456-7890', '(954) 123-4567', '+44 20 7946 0958', '(416) 362-1234',
    '(800) 356-9377', '(954) 555-1234', '(954) 999-9999', '(911) 280-5673', '(954) 911-5673', undefined]) {
    assert.equal(isValidUsPhone(v), false, String(v))
  }
})
