import './reverseProspecting.env.js'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { buildOwnerAlert, classifyOwner, homeMessage, publicDemand, rankBuyers, summarizeDemand, MAX_BUYERS_PER_LISTING } from './agentTools.js'
import { PRICE_TOLERANCE } from './areaBuyers.js'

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
  it('@mentions the owning agent the way SureSend saves mentions, with the home, why, and link', () => {
    const a = buildOwnerAlert({
      listingAgent: 'Sam Agent',
      owner: { id: 'u2', email: 'pat@team.com', name: 'Pat Owner' },
      buyerName: 'Jane Doe',
      buyerEmail: 'jane@x.com',
      home: { address: '123 Main St, Boca Raton', listPrice: 650000, mlsNumber: 'A1' },
      reasons: ['Saved search "Boca"'],
      url: 'https://www.floridahomefinder.com/listing/A1',
    })
    assert.equal(a.subject, 'Team listing fits your client Jane Doe')
    assert.match(a.html, /^<p><span class="mention" data-mention-id="u2" data-mention-email="pat@team.com">@Pat Owner<\/span> Sam Agent has a listing/)
    assert.match(a.html, /\$650,000, MLS A1/)
    assert.match(a.html, /Why: Saved search &quot;Boca&quot;/)
    assert.match(a.html, /<a href="https:\/\/www.floridahomefinder.com\/listing\/A1">/)
    assert.match(a.html, /Send it to Jane Doe and loop in Sam Agent/)
  })
})

describe('summarizeDemand', () => {
  it('counts buyers by source and recent activity, with the shared price band', () => {
    const now = new Date('2026-12-15T12:00:00Z')
    const lead = (sources: string[], at?: string) => ({
      email: 'x', lastActivityAt: at ? new Date(at) : undefined,
      homes: [{ candidate: {} as never, reasons: [], sources: sources as never, inAlertEmail: false }],
    })
    const d = summarizeDemand(
      [lead(['fhf_saved_search'], '2026-12-10'), lead(['fhf_browsing', 'fhf_saved_search']), lead(['fhf_browsing'], '2026-10-01')],
      600000,
      now,
    )
    assert.deepEqual(d, { total: 3, savedSearch: 2, browsing: 2, activeLast30Days: 1, priceLow: Math.round(600000 * (1 - PRICE_TOLERANCE)), priceHigh: Math.round(600000 * (1 + PRICE_TOLERANCE)) })
  })

  it('publicDemand hides totals under 3', () => {
    const d = { total: 2, savedSearch: 2, browsing: 0, activeLast30Days: 0, priceLow: 1, priceHigh: 2 }
    assert.equal(publicDemand(d), null)
    assert.deepEqual(publicDemand({ ...d, total: 3 }), { count: 3, savedSearch: 2, browsing: 0, activeLast30Days: 0, priceLow: 1, priceHigh: 2 })
  })
})

describe('homeMessage', () => {
  const home = { mlsNumber: 'M1', address: '1 Main St, Boca Raton', listPrice: 650000, url: 'https://x/listing/M1' }
  it('greets by first name and says why it is news', () => {
    assert.equal(
      homeMessage({ ...home, trigger: 'price_drop' }, 'Jane Carter'),
      'Hi Jane, this home just dropped its price and looks like a great fit for you: 1 Main St, Boca Raton, $650,000. https://x/listing/M1',
    )
    assert.match(homeMessage({ ...home, trigger: 'new' }), /^This home just hit the market and/)
  })
})
