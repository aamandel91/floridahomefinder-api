import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  applyBoardFieldParity,
  applyClosingDateWindow,
  applyClosingDate,
} from './boardFieldParity.js'

const run = (params: Record<string, any>) => {
  const p = JSON.parse(JSON.stringify(params))
  applyBoardFieldParity(p)
  return p
}

test('Stories 1 also matches the per-home Stories field (board 177)', () => {
  const p = run({ type: 'sale', 'raw.StoriesTotal': '1' })
  assert.equal(p['raw.StoriesTotal'], undefined)
  assert.deepEqual(p.body.queries, [{ 'raw.StoriesTotal': '1' }, { 'raw.Stories': '1' }])
})

test('1 Story niche (Levels=One) also matches Stories=1', () => {
  const p = run({ 'raw.Levels': 'One' })
  assert.deepEqual(p.body.queries, [{ 'raw.Levels': 'One' }, { 'raw.Stories': '1' }])
})

test('Stories 3+ (exclusions) and agent story ranges also search the per-home Stories field', () => {
  const nots = ['not:0', 'not:1', 'not:2', 'not:null']
  assert.deepEqual(run({ 'raw.StoriesTotal': nots }).body.queries, [{ 'raw.StoriesTotal': nots }, { 'raw.Stories': nots }])
  assert.deepEqual(run({ 'raw.StoriesTotal': ['2', '3'] }).body.queries, [
    { 'raw.StoriesTotal': ['2', '3'] },
    { 'raw.Stories': ['2', '3'] },
  ])
})

test('Gated amenity also matches community and security features; other amenities ride along', () => {
  const p = run({ amenities: ['Pool', 'Gated'] })
  assert.equal(p.amenities, undefined)
  assert.deepEqual(p.body.queries, [
    { amenities: ['Pool', 'Gated'] },
    { amenities: ['Pool'], 'raw.CommunityFeatures': 'contains:Gated' },
    { amenities: ['Pool'], 'raw.SecurityFeatures': 'contains:Gated' },
  ])
})

test('Gated niche (CommunityFeatures) also matches security features and the amenity', () => {
  const p = run({ 'raw.CommunityFeatures': 'contains:Gated' })
  assert.deepEqual(p.body.queries, [
    { 'raw.CommunityFeatures': 'contains:Gated' },
    { 'raw.SecurityFeatures': 'contains:Gated' },
    { amenities: ['Gated'] },
  ])
})

test('Parking N+ also matches garage spaces (board 177 has no parking total)', () => {
  const p = run({ minParkingSpaces: 2 })
  assert.equal(p.minParkingSpaces, undefined)
  assert.deepEqual(p.body.queries, [{ minParkingSpaces: 2 }, { minGarageSpaces: 2 }])
})

test('Private Pool No is "not true", so board 177 blanks count', () => {
  const p = run({ 'raw.PoolPrivateYN': 'false' })
  assert.deepEqual(p['raw.PoolPrivateYN'], ['not:true', 'not:True'])
  assert.equal(p.body, undefined)
  assert.equal(run({ 'raw.PoolPrivateYN': 'true' })['raw.PoolPrivateYN'], 'true')
})

test('a token ANDed with others on its field becomes its own group', () => {
  const p = run({
    'raw.LotFeatures': ['contains:CornerLot', 'contains:FruitTrees'],
    operator: 'and:raw.LotFeatures',
  })
  assert.deepEqual(p.body.queries, [
    { 'raw.LotFeatures': ['contains:CornerLot', 'contains:FruitTrees'], operator: 'and:raw.LotFeatures' },
    { 'raw.LotFeatures': 'contains:CornerLot', operator: 'and:raw.LotFeatures', 'raw.ExteriorFeatures': 'contains:FruitTrees' },
  ])
  assert.equal(p['raw.LotFeatures'], undefined)
  assert.equal(p.operator, undefined)
})

test('OR-mode values keep the whole list as one branch', () => {
  const p = run({ 'raw.LotFeatures': ['contains:CornerLot', 'contains:FruitTrees'] })
  assert.deepEqual(p.body.queries, [
    { 'raw.LotFeatures': ['contains:CornerLot', 'contains:FruitTrees'] },
    { 'raw.ExteriorFeatures': 'contains:FruitTrees' },
  ])
})

test('branches multiply with queries already in the body (seasonal, Impact Glass)', () => {
  const p = run({
    minParkingSpaces: 1,
    body: { queries: [{ 'raw.WindowFeatures': 'contains:ImpactGlass' }, { 'raw.CustomProperty_StormProtection': 'contains:ImpactGlass' }] },
  })
  assert.equal(p.body.queries.length, 4)
  assert.deepEqual(p.body.queries[1], { 'raw.WindowFeatures': 'contains:ImpactGlass', minGarageSpaces: 1 })
})

test('Exterior Storage and a Storm Shutters branch on the same field are ANDed, not overwritten', () => {
  const p = run({
    'raw.ExteriorFeatures': 'contains:Storage',
    body: { queries: [{ 'raw.ExteriorFeatures': 'contains:StormSecurityShutters' }] },
  })
  assert.deepEqual(p.body.queries[0], {
    'raw.ExteriorFeatures': ['contains:StormSecurityShutters', 'contains:Storage'],
    operator: 'and:raw.ExteriorFeatures',
  })
})

test('Short-term rentals also matches the Miami "daily rentals allowed" value', () => {
  const p = run({ 'raw.CustomProperty_Restrictions': 'contains:ShortTermRentalsAllowed' })
  assert.deepEqual(p.body.queries, [
    { 'raw.CustomProperty_Restrictions': 'contains:ShortTermRentalsAllowed' },
    { 'raw.CustomProperty_Restrictions': 'contains:DailyRentalsAllowed' },
  ])
})

test('searches without these filters are untouched', () => {
  const params = { type: 'sale', minPrice: 500000, 'raw.PoolPrivateYN': 'true', amenities: ['Pool'] }
  assert.deepEqual(run(params), params)
})

test('agent widget: community features board 177 files elsewhere on board 175', () => {
  assert.deepEqual(run({ 'raw.CommunityFeatures': 'contains:GolfCourseCommunity' }).body.queries, [
    { 'raw.CommunityFeatures': 'contains:GolfCourseCommunity' },
    { 'raw.AssociationAmenities': 'contains:GolfCourse' },
  ])
  assert.deepEqual(run({ 'raw.AssociationAmenities': 'contains:Gated' }).body.queries, [
    { 'raw.AssociationAmenities': 'contains:Gated' },
    { 'raw.CommunityFeatures': 'contains:Gated' },
    { 'raw.SecurityFeatures': 'contains:Gated' },
  ])
})

test('agent widget: OR list keeps one branch and adds every missing alias', () => {
  const p = run({ 'raw.CommunityFeatures': ['contains:Clubhouse', 'contains:Fitness', 'contains:Marina'] })
  assert.deepEqual(p.body.queries, [
    { 'raw.CommunityFeatures': ['contains:Clubhouse', 'contains:Fitness', 'contains:Marina'] },
    { 'raw.AssociationAmenities': 'contains:Clubhouse' },
    { 'raw.AssociationAmenities': 'contains:Fitness' },
  ])
})

test('an alias already in the list adds nothing (site View City + Skyline)', () => {
  const params = { 'raw.View': ['contains:City', 'contains:Skyline'] }
  assert.deepEqual(run(params), params)
})

test('agent widget "leave out" also leaves the fact out where the other board keeps it', () => {
  const p = run({ 'raw.CommunityFeatures': 'notContains:Gated' })
  assert.equal(p.body, undefined)
  assert.equal(p['raw.SecurityFeatures'], 'notContains:Gated')
  const q = run({ 'raw.CustomProperty_Restrictions': ['notContains:BuyerApprovalRequired', 'notContains:NoBoats'], operator: 'and:raw.CustomProperty_Restrictions' })
  assert.deepEqual(q['raw.CustomProperty_Restrictions'], [
    'notContains:BuyerApprovalRequired',
    'notContains:NoBoats',
    'notContains:AssociationApprovalRequired',
  ])
  assert.equal(q.operator, 'and:raw.CustomProperty_Restrictions')
})

test('Fence (board 177) also matches board 175 Fencing values', () => {
  const p = run({ 'raw.ExteriorFeatures': 'contains:Fence' })
  assert.equal(p.body.queries.length, 2)
  assert.ok(p.body.queries[1]['raw.Fencing'].includes('contains:Fenced'))
})

test('New construction No is "not true"; HOA flag follows the fee like the site', () => {
  assert.deepEqual(run({ 'raw.NewConstructionYN': 'false' })['raw.NewConstructionYN'], ['not:true', 'not:True'])
  const no = run({ 'raw.AssociationYN': 'false' })
  assert.equal(no['raw.AssociationYN'], undefined)
  assert.equal(no.maxMaintenanceFee, 0)
  assert.deepEqual(run({ 'raw.AssociationYN': 'true' }).body.queries, [
    { 'raw.AssociationYN': 'true' },
    { minMaintenanceFee: 1 },
  ])
})

test('sold-date windows search the closing date (board 175 soldDate = contract date)', () => {
  const p: Record<string, any> = { minSoldDate: '2026-11-18', maxSoldDate: '2026-12-18', fields: 'mlsNumber,soldDate' }
  applyClosingDateWindow(p)
  assert.deepEqual(p, {
    minClosedDate: '2026-11-18',
    maxClosedDate: '2026-12-18',
    fields: 'mlsNumber,soldDate,timestamps.closedDate',
  })
  const keep: Record<string, any> = { minSoldDate: '2026-01-01', minClosedDate: '2026-02-01', fields: 'soldDate,timestamps' }
  applyClosingDateWindow(keep)
  assert.deepEqual(keep, { minClosedDate: '2026-02-01', fields: 'soldDate,timestamps' })
})

test('a row shows its closing date as the sold date', () => {
  const row: Record<string, any> = { soldDate: '2022-02-23T00:00:00.000-00:00', timestamps: { closedDate: '2026-12-11T00:00:00.000-00:00' } }
  applyClosingDate(row)
  assert.equal(row.soldDate, '2026-12-11T00:00:00.000-00:00')
  const active: Record<string, any> = { soldDate: null, timestamps: { closedDate: null } }
  applyClosingDate(active)
  assert.equal(active.soldDate, null)
})

test('Complete storm protection also matches board 175 impact glass, never partial glass', () => {
  const STORM = 'raw.CustomProperty_StormProtection'
  const glass = { [STORM]: ['contains:ImpactGlass', 'notContains:PartialImpactGlass'], operator: [`and:${STORM}`] }
  for (const value of ['contains:Complete', 'contains:CompleteImpactGlass']) {
    const p = run({ type: 'sale', [STORM]: value })
    assert.equal(p[STORM], undefined)
    assert.deepEqual(
      p.body.queries.map((q: Record<string, unknown>) => ({ ...q, ...(q.operator ? { operator: [q.operator].flat() } : {}) })),
      [{ [STORM]: value }, glass],
    )
  }
})

test('Maintenance Grounds and Beach Access amenities also match board 177 community features', () => {
  assert.deepEqual(run({ amenities: ['Maintenance Grounds'] }).body.queries, [
    { amenities: ['Maintenance Grounds'] },
    { 'raw.CommunityFeatures': 'contains:MaintainedCommunity' },
  ])
  assert.deepEqual(run({ amenities: ['Beach Access'] }).body.queries, [
    { amenities: ['Beach Access'] },
    { 'raw.CommunityFeatures': 'contains:Beach' },
  ])
})
