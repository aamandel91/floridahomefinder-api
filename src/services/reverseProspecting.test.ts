import './reverseProspecting.env.js'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import {
  browsingReason,
  buildTaskText,
  buildViewerProfile,
  rankLeads,
  savedSearchReason,
  toCandidate,
  fixerRoomsOf,
  leadAdder,
  matchInvestorLeads,
  MAX_HOMES_PER_LEAD,
  type Candidate,
  type LeadMatch,
} from './reverseProspecting.js'
import { readProspects } from './ruusterProspects.js'

const now = Date.parse('2026-12-12T12:30:00Z')
const since = now - 24 * 60 * 60 * 1000
const base = {
  mlsNumber: 'A1',
  status: 'A',
  type: 'sale',
  listPrice: '650000',
  address: { streetNumber: '123', streetName: 'Main', streetSuffix: 'St', city: 'Boca Raton', zip: '33496', area: 'Palm Beach' },
  map: { latitude: '26.42', longitude: '-80.17' },
  details: { numBedrooms: 4 },
}

describe('toCandidate', () => {
  it('takes a listing first on market since yesterday', () => {
    const c = toCandidate({ ...base, listDate: '2026-12-11T00:00:00.000Z' } as never, since, now)
    assert.equal(c?.trigger, 'new')
    assert.equal(c?.address, '123 Main St, Boca Raton')
    assert.equal(c?.zip, '33496')
  })

  it('keeps the listing agents for team-listing lookups', () => {
    const c = toCandidate({ ...base, listDate: '2026-12-11', agents: [{ agentId: 3001 }, { agentId: 0 }] } as never, since, now)
    assert.deepEqual(c?.agentIds, ['3001'])
  })

  it('takes a price cut in the window only when below the original price', () => {
    const cut = { ...base, listDate: '2026-10-01', originalPrice: '700000', timestamps: { lastPriceChanged: '2026-12-12T02:00:00Z' } }
    assert.equal(toCandidate(cut as never, since, now)?.trigger, 'price_drop')
    assert.equal(toCandidate({ ...cut, originalPrice: '600000' } as never, since, now), null) // a raise
    assert.equal(toCandidate({ ...cut, timestamps: { lastPriceChanged: '2026-12-01T00:00:00Z' } } as never, since, now), null)
  })

  it('skips old listings, rentals and other counties', () => {
    assert.equal(toCandidate({ ...base, listDate: '2026-11-01' } as never, since, now), null)
    assert.equal(toCandidate({ ...base, listDate: '2026-12-12', type: 'lease' } as never, since, now), null)
    assert.equal(toCandidate({ ...base, listDate: '2026-12-12', address: { ...base.address, area: 'Miami-Dade' } } as never, since, now), null)
  })
})

const home: Candidate = { mlsNumber: 'A1', listPrice: 650_000, trigger: 'new', address: '123 Main St, Boca Raton', zip: '33496', city: 'Boca Raton', lat: 26.42, long: -80.17, beds: 4 }

describe('savedSearchReason', () => {
  it('uses the buyer-count matcher and the minimum beds', () => {
    const s = { name: 'Boca 4 bed', filters: { city: ['Boca Raton'], maxPrice: 700_000, minBeds: 4 }, polygons: [] }
    assert.equal(savedSearchReason(s as never, home), 'Saved search "Boca 4 bed"')
    assert.equal(savedSearchReason({ ...s, filters: { ...s.filters, minBeds: 5 } } as never, home), null)
    assert.equal(savedSearchReason({ ...s, filters: { ...s.filters, maxPrice: 500_000 } } as never, home), null)
  })
})

describe('browsing profile', () => {
  const facts = new Map([
    ['V1', { price: 600_000, beds: 3 }],
    ['V2', { price: 700_000, beds: 4 }],
    ['V3', { price: 640_000, beds: 4 }],
  ])

  it('needs 2+ homes viewed in the zip and a price near their median', () => {
    const p = buildViewerProfile([{ mlsNumber: 'V1', zip: '33496' }, { mlsNumber: 'V2', zip: '33496' }, { mlsNumber: 'V3', zip: '33434' }], facts)
    assert.deepEqual([...p.zips], ['33496'])
    assert.equal(p.medianPrice, 640_000)
    assert.match(browsingReason(p, home) ?? '', /Viewed 2 homes in 33496/)
    assert.equal(browsingReason(p, { ...home, listPrice: 2_400_000 }), null)
    assert.equal(browsingReason(p, { ...home, zip: '33434' }), null) // only one home there
    assert.equal(browsingReason(p, { ...home, beds: 2 }), null)
  })

  it('never matches without price data', () => {
    const p = buildViewerProfile([{ mlsNumber: 'X1', zip: '33496' }, { mlsNumber: 'X2', zip: '33496' }], new Map())
    assert.equal(browsingReason(p, home), null)
  })
})

describe('rankLeads and buildTaskText', () => {
  const h = (mls: string, trigger: Candidate['trigger'], reasons: string[]) => ({
    candidate: { ...home, mlsNumber: mls, trigger }, reasons, sources: [], inAlertEmail: false,
  })

  it('keeps the best homes per lead and puts the most recently active lead first', () => {
    const quiet: LeadMatch = { email: 'q@x.com', homes: [h('A', 'new', ['r'])] }
    const busy: LeadMatch = {
      email: 'b@x.com', lastActivityAt: new Date(now),
      homes: [h('A', 'new', ['r']), h('B', 'price_drop', ['r']), h('C', 'new', ['r', 's']), h('D', 'new', ['r'])],
    }
    const [first, second] = rankLeads([quiet, busy])
    assert.equal(first.email, 'b@x.com')
    assert.equal(second.email, 'q@x.com')
    assert.equal(first.homes.length, MAX_HOMES_PER_LEAD)
    assert.deepEqual(first.homes.map((x) => x.candidate.mlsNumber), ['C', 'B', 'A'])
  })

  it('writes one task per lead naming every home and why', () => {
    const { title, note } = buildTaskText({
      email: 'jane@x.com', name: 'Jane Doe',
      homes: [{ ...h('A1', 'new', ['Saved search "Boca"']), inAlertEmail: true }, h('B2', 'price_drop', ['Viewed 3 homes in 33496'])],
    })
    assert.equal(title, 'Reverse prospect: 2 homes fit Jane Doe')
    assert.match(note, /123 Main St, Boca Raton \(New listing, \$650,000\)/)
    assert.match(note, /Price drop/)
    assert.match(note, /already got this home in their FHF alert email/)
    assert.match(note, /\/listing\/A1/)
    assert.doesNotMatch(note, /team's listing/)
  })

  it('tells the owner when the home is a team listing', () => {
    const home = h('A1', 'new', ['Saved search "Boca"'])
    home.candidate.listedBy = 'Sam Agent'
    const { note } = buildTaskText({ email: 'jane@x.com', homes: [home] })
    assert.match(note, /Our team's listing \(Sam Agent\)\. Send it to them\./)
  })
})

describe('readProspects (Ruuster)', () => {
  it('keeps leads with an email whose criteria are not a clear miss', () => {
    const rows = readProspects({
      data: {
        prospects: [
          { lead: { email: 'a@x.com', firstName: 'Ann', lastName: 'Lee' }, searches: [{ name: 'Boca pools' }], criteriaFit: 'yes' },
          { lead: { email: 'b@x.com' }, searches: [], criteriaFit: 'no' },
          { lead: {}, criteriaFit: 'yes' },
        ],
      },
    })
    assert.deepEqual(rows, [{ email: 'a@x.com', name: 'Ann Lee', searchName: 'Boca pools' }])
  })
})

describe('investor (fixer-upper) matches', () => {
  const ii = (overall: string, kitchen?: string, bathroom?: string) => ({
    imageInsights: { summary: { quality: { qualitative: { overall, features: { kitchen, bathroom } } } } },
  })
  it('finds Fair/Poor overall, kitchen or bathroom', () => {
    assert.deepEqual(fixerRoomsOf(ii('average', 'poor', 'below average')), ['kitchen', 'bathroom'])
    assert.deepEqual(fixerRoomsOf(ii('poor')), ['overall'])
    assert.equal(fixerRoomsOf(ii('average', 'excellent')), undefined)
    assert.equal(fixerRoomsOf({}), undefined)
    const c = toCandidate({ ...base, listDate: '2026-12-11', ...ii('average', 'poor') } as never, since, now)
    assert.deepEqual(c?.fixerRooms, ['kitchen'])
  })

  it('matches investor leads by viewed ZIP or saved-search city, as fhf_investor', () => {
    const leads = new Map()
    const add = leadAdder(leads)
    const c = { mlsNumber: 'F1', listPrice: 400000, trigger: 'new', address: '1 A St, Hollywood', zip: '33021', city: 'Hollywood', fixerRooms: ['kitchen'] } as Candidate
    matchInvestorLeads(c, [
      { email: 'zip@x.com', zips: new Set(['33021']), cities: new Set() },
      { email: 'city@x.com', zips: new Set(), cities: new Set(['hollywood']) },
      { email: 'far@x.com', zips: new Set(['33496']), cities: new Set(['boca raton']) },
    ], add)
    assert.deepEqual([...leads.keys()].sort(), ['city@x.com', 'zip@x.com'])
    const home = leads.get('city@x.com').homes[0]
    assert.deepEqual(home.sources, ['fhf_investor'])
    assert.match(home.reasons[0], /Fixer-upper \(rated Fair\/Poor: kitchen\); investor-tagged lead saved a search in Hollywood/)
  })

  it('ignores homes that are not fixer-uppers', () => {
    const leads = new Map()
    matchInvestorLeads({ mlsNumber: 'N1', listPrice: 1, trigger: 'new', address: '', zip: '33021' } as Candidate,
      [{ email: 'zip@x.com', zips: new Set(['33021']), cities: new Set() }], leadAdder(leads))
    assert.equal(leads.size, 0)
  })
})
