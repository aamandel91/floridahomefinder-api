import './reverseProspecting.env.js'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { buildOwnerAlert, classifyOwner, rankBuyers, MAX_BUYERS_PER_LISTING } from './agentTools.js'

const names = (id: string) => ({ u2: 'Pat Owner' })[id]

describe('classifyOwner', () => {
  it('sorts buyers into mine, pond, another agent, unassigned, not in SureSend', () => {
    assert.equal(classifyOwner(null, 'u1', names).kind, 'not_in_crm')
    assert.equal(classifyOwner({ id: 'p', assignedUserId: 'u1' }, 'u1', names).kind, 'mine')
    assert.equal(classifyOwner({ id: 'p', assignedUserId: 'u2', pondId: 'pond9' }, 'u1', names).kind, 'pond')
    assert.equal(classifyOwner({ id: 'p' }, 'u1', names).kind, 'unassigned')
    assert.deepEqual(classifyOwner({ id: 'p', assignedUserId: 'u2' }, 'u1', names), {
      personId: 'p', kind: 'agent', agentId: 'u2', agentName: 'Pat Owner',
    })
  })
})

describe('rankBuyers', () => {
  const lead = (email: string, reasons: string[], at?: string) => ({
    email,
    lastActivityAt: at ? new Date(at) : undefined,
    homes: [{ candidate: { mlsNumber: 'M1' } as never, reasons, sources: [], inAlertEmail: false }],
  })
  it('puts the strongest fits first, then the most recent activity, and caps the list', () => {
    const out = rankBuyers(
      [lead('a@x.com', ['r1'], '2026-12-01'), lead('b@x.com', ['r1', 'r2']), lead('c@x.com', ['r1'], '2026-12-10')],
      'M1',
    )
    assert.deepEqual(out.map((b) => b.email), ['b@x.com', 'c@x.com', 'a@x.com'])
    const many = Array.from({ length: 40 }, (_, i) => lead(`${i}@x.com`, ['r']))
    assert.equal(rankBuyers(many, 'M1').length, MAX_BUYERS_PER_LISTING)
    assert.equal(rankBuyers(many, 'OTHER').length, 0)
  })
})

describe('buildOwnerAlert', () => {
  it('names the listing, why it fits, the link, and asks the owner to send it', () => {
    const a = buildOwnerAlert({
      listingAgent: 'Sam Agent',
      buyerName: 'Jane Doe',
      buyerEmail: 'jane@x.com',
      home: { address: '123 Main St, Boca Raton', listPrice: 650000, mlsNumber: 'A1' },
      reasons: ['Saved search "Boca"'],
      url: 'https://www.floridahomefinder.com/listing/A1',
    })
    assert.equal(a.subject, 'Team listing fits your client Jane Doe')
    assert.match(a.note, /Sam Agent has a listing that looks like a fit for Jane Doe/)
    assert.match(a.note, /\$650,000, MLS A1/)
    assert.match(a.note, /Send it to Jane Doe and loop in Sam Agent/)
    assert.equal(a.task, 'Send 123 Main St, Boca Raton to Jane Doe (team listing, Sam Agent)')
  })
})
