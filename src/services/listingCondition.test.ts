import { test } from 'node:test'
import assert from 'node:assert/strict'
import { conditionTagLabel } from './listingCondition.js'

const q = (overall: string, features: Record<string, string> = {}, status = 'A') => ({
  status,
  imageInsights: { summary: { quality: { qualitative: { overall, features } } } },
})

test('condition tag: best positive label only, active listings only', () => {
  assert.equal(conditionTagLabel(q('excellent')), 'Move-In Ready')
  assert.equal(conditionTagLabel(q('average', { kitchen: 'excellent', bathroom: 'excellent' })), 'Updated Kitchen')
  assert.equal(conditionTagLabel(q('average', { bathroom: 'excellent' })), 'Updated Bathrooms')
  assert.equal(conditionTagLabel(q('poor')), undefined)
  assert.equal(conditionTagLabel(q('excellent', {}, 'U')), undefined)
  assert.equal(conditionTagLabel({}), undefined)
})
