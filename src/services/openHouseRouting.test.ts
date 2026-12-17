import assert from 'node:assert/strict'
import { openHouseRouting } from './suresendLeadDefaults.js'

const host = 'host-1'
assert.deepEqual(openHouseRouting({ hostUserId: host, isNew: true }), { assignTo: host })
assert.deepEqual(openHouseRouting({ hostUserId: host, isNew: false }), { assignTo: host }, 'no agent → host')
assert.deepEqual(openHouseRouting({ hostUserId: host, isNew: false, pondId: 'p1' }), { assignTo: host }, 'pond → host')
assert.deepEqual(
  openHouseRouting({ hostUserId: host, isNew: false, pondId: 'p1', assignedUserId: 'a2' }),
  { assignTo: host },
  'pond wins over a stale agent id',
)
assert.deepEqual(openHouseRouting({ hostUserId: host, isNew: false, pondId: 'dnc', inDncPond: true }), { assignTo: host, fromDncPond: true })
assert.deepEqual(openHouseRouting({ hostUserId: host, isNew: false, assignedUserId: 'a2' }), { keptAgentId: 'a2' })
assert.deepEqual(openHouseRouting({ hostUserId: host, isNew: false, assignedUserId: host }), {})
console.log('openHouseRouting tests passed')
