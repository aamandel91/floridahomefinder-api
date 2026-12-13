import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mlsPlaceName } from './activeMarkets.js'

test('mlsPlaceName drops periods the MLS does not use', () => {
  assert.equal(mlsPlaceName('Port St. Lucie'), 'Port St Lucie')
  assert.equal(mlsPlaceName('St. Lucie'), 'St Lucie')
  assert.equal(mlsPlaceName('Boca Raton'), 'Boca Raton')
})
