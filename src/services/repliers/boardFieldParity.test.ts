import { test } from 'node:test'
import assert from 'node:assert/strict'

import { applyBoardFieldParity, needsBoardFieldParity } from './boardFieldParity.js'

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

test('Stories 3+ exclusions are left alone', () => {
  const p = run({ 'raw.StoriesTotal': ['not:0', 'not:1', 'not:2', 'not:null'] })
  assert.equal(p.body, undefined)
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

test('searches without these filters are untouched (and may use Elasticsearch)', () => {
  const params = { type: 'sale', minPrice: 500000, 'raw.PoolPrivateYN': 'true', amenities: ['Pool'] }
  assert.deepEqual(run(params), params)
  assert.equal(needsBoardFieldParity(params), false)
  assert.equal(needsBoardFieldParity({ minParkingSpaces: 1 }), true)
})
