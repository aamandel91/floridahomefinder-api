import assert from 'node:assert/strict'
import { test } from 'node:test'

import { siteAlertFrequency } from './siteAlertFrequency.js'

test('siteAlertFrequency accepts the buyer choices', () => {
  assert.equal(siteAlertFrequency('instant'), 'instant')
  assert.equal(siteAlertFrequency('daily'), 'daily')
  assert.equal(siteAlertFrequency('Weekly'), 'weekly')
  assert.equal(siteAlertFrequency(' monthly '), 'monthly')
})

test('siteAlertFrequency ignores anything else', () => {
  assert.equal(siteAlertFrequency('hourly'), undefined)
  assert.equal(siteAlertFrequency(''), undefined)
  assert.equal(siteAlertFrequency(7), undefined)
  assert.equal(siteAlertFrequency(undefined), undefined)
})
