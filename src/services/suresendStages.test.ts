import './reverseProspecting.env.js'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { orderStageNames } from './suresend.js'

describe('orderStageNames', () => {
  it('puts sub-stages right after their parent, by position (nested shape)', () => {
    const rows = [
      { id: 'b', name: 'Active Client', position: 1, subStages: [
        { name: 'Buyer - Showing Homes', position: 1, parentId: 'b' },
        { name: 'Buyer - Signed Rep Agreement', position: 0, parentId: 'b' },
      ] },
      { id: 'a', name: 'Lead', position: 0 },
      { id: 'c', name: 'Trash', position: 12, active: false },
    ]
    assert.deepEqual(orderStageNames(rows), ['Lead', 'Active Client', 'Buyer - Signed Rep Agreement', 'Buyer - Showing Homes'])
  })
  it('reads the flat parentId shape too', () => {
    const rows = [
      { id: 'b', name: 'Active Client', position: 1 },
      { id: 'x', name: 'Buyer - Showing Homes', position: 1, parentId: 'b' },
      { id: 'a', name: 'Lead', position: 0 },
    ]
    assert.deepEqual(orderStageNames(rows), ['Lead', 'Active Client', 'Buyer - Showing Homes'])
  })
})
