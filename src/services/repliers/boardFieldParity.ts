/**
 * Board parity (Andy, 2026-12-18): a filter must find the same kind of home
 * on Beaches MLS (board 175) and Miami MLS (board 177). Some facts sit in a
 * different MLS field, or under a different value, on each board. The site
 * keeps sending its usual filter; here it becomes a Repliers POST body
 * `queries` union of every field that holds the fact, multiplied with any
 * branches already there (same mechanism as Impact Glass and seasonal).
 *
 * Active sales, Dec 18 2026 (board 175 / 177), before → field added:
 *   Stories 1 (StoriesTotal=1)     10,124 / 1,007  → Stories=1 (18,222 / 7,080)
 *   1 Story niche (Levels=One)     17,584 / 1,226  → Stories=1
 *   Gated (amenities / Community)   9,468 / 1,214  → SecurityFeatures GatedCommunity
 *   Golf Community                  1,862 /   387  → CommunityFeatures GolfCourseCommunity
 *   Parking N+ (ParkingTotal)      21,684 / 1,572  → GarageSpaces (177 never fills ParkingTotal)
 *   Private Pool No (YN=false)     18,870 /     0  → YN not true (177 leaves false blank)
 *   Short-term rentals allowed      1,198 /     0  → DailyRentalsAllowed (177 value)
 *   Fruit trees (LotFeatures)         862 /     0  → ExteriorFeatures FruitTrees (177)
 *   Interior storage                4,070 /     0  → RoomType StorageRoom (177)
 *   Exterior storage                1,680 /     0  → ExteriorFeatures Shed (177)
 *   Community security                923 /    84  → SecurityFeatures SecurityGuard (177)
 * Other gaps are the same field left blank on one board: nothing to add.
 */

import { mergeQueryClause } from '../exactSearch.js'

type Query = Record<string, unknown>
type Params = Record<string, any>

/** A token on a comma-list raw field (sent as `contains:Token`) and where else it lives. */
const TOKEN_ALIASES: Array<{ field: string; token: string; also: Query[] }> = [
  { field: 'raw.CommunityFeatures', token: 'Gated', also: [{ 'raw.SecurityFeatures': 'contains:Gated' }, { amenities: ['Gated'] }] },
  { field: 'raw.LotFeatures', token: 'FruitTrees', also: [{ 'raw.ExteriorFeatures': 'contains:FruitTrees' }] },
  {
    field: 'raw.CustomProperty_Restrictions',
    token: 'ShortTermRentalsAllowed',
    also: [{ 'raw.CustomProperty_Restrictions': 'contains:DailyRentalsAllowed' }],
  },
  { field: 'raw.InteriorFeatures', token: 'Storage', also: [{ 'raw.RoomType': 'contains:StorageRoom' }] },
  { field: 'raw.ExteriorFeatures', token: 'Storage', also: [{ 'raw.ExteriorFeatures': 'contains:Shed' }] },
]

/** More Filters amenities (`amenities=`) and where else each lives. */
const AMENITY_ALIASES: Record<string, Query[]> = {
  gated: [{ 'raw.CommunityFeatures': 'contains:Gated' }, { 'raw.SecurityFeatures': 'contains:Gated' }],
  'golf course': [{ 'raw.CommunityFeatures': 'contains:Golf' }],
  security: [{ 'raw.SecurityFeatures': 'contains:SecurityGuard' }],
}

/** Exact single values: home stories. */
const VALUE_ALIASES: Array<{ field: string; value: string; also: Query[] }> = [
  { field: 'raw.StoriesTotal', value: '1', also: [{ 'raw.Stories': '1' }] },
  { field: 'raw.StoriesTotal', value: '2', also: [{ 'raw.Stories': '2' }] },
  { field: 'raw.Levels', value: 'One', also: [{ 'raw.Stories': '1' }] },
  { field: 'raw.Levels', value: 'Two', also: [{ 'raw.Stories': '2' }] },
]

const asList = (value: unknown): string[] =>
  Array.isArray(value) ? value.map(String) : value == null || value === '' ? [] : [String(value)]

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/**
 * `amenities` lists are joined (Repliers ANDs them). Other keys merge like the
 * exact search's bundles: two `contains:` sets on one field are ANDed.
 */
const mergeQuery = (base: Query, extra: Query): Query => {
  const { amenities, ...rest } = extra
  const out = mergeQueryClause(base, rest)
  if (amenities !== undefined) out['amenities'] = [...new Set([...asList(base['amenities']), ...asList(amenities)])]
  return out
}

const multiply = (current: Query[], group: Query[]): Query[] =>
  current.flatMap((base) => group.map((choice) => mergeQuery(base, choice)))

const operatorList = (params: Params) => asList(params['operator'])

/** Rewrites board-specific filters into `queries` branches, in place. */
export function applyBoardFieldParity(params: Params): void {
  const groups: Query[][] = []

  for (const rule of TOKEN_ALIASES) {
    const values = asList(params[rule.field])
    const wanted = `contains:${rule.token}`
    const i = values.findIndex((v) => same(v, wanted))
    if (i < 0) continue
    const andMode = values.length === 1 || operatorList(params).includes(`and:${rule.field}`)
    if (andMode) {
      // The token is ANDed with the field's other values: it becomes its own group.
      const rest = values.filter((_, j) => j !== i)
      if (rest.length) params[rule.field] = rest.length === 1 ? rest[0] : rest
      else delete params[rule.field]
      groups.push([{ [rule.field]: values[i] }, ...rule.also])
    } else {
      // Repeated values are an OR: the whole list stays one branch.
      delete params[rule.field]
      groups.push([{ [rule.field]: values }, ...rule.also])
    }
  }

  const amenities = asList(params['amenities'])
  const matched = amenities.filter((a) => AMENITY_ALIASES[a.trim().toLowerCase()])
  if (matched.length) {
    const rest = amenities.filter((a) => !matched.includes(a))
    delete params['amenities']
    // Top-level and query-level `amenities` would collide: the rest rides in every branch.
    if (rest.length) groups.push([{ amenities: rest }])
    for (const token of matched) {
      groups.push([{ amenities: [token] }, ...AMENITY_ALIASES[token.trim().toLowerCase()]])
    }
  }

  for (const rule of VALUE_ALIASES) {
    const values = asList(params[rule.field])
    if (values.length !== 1 || !same(values[0], rule.value)) continue
    delete params[rule.field]
    groups.push([{ [rule.field]: values[0] }, ...rule.also])
  }

  const parking = Number(params['minParkingSpaces'])
  if (Number.isInteger(parking) && parking > 0) {
    delete params['minParkingSpaces']
    groups.push([{ minParkingSpaces: parking }, { minGarageSpaces: parking }])
  }

  // Board 177 stores only true: "no private pool" is "not true" (blank included).
  const pool = asList(params['raw.PoolPrivateYN'])
  if (pool.length === 1 && same(pool[0], 'false')) {
    params['raw.PoolPrivateYN'] = ['not:true', 'not:True']
  }

  if (!groups.length) return
  const body = (params['body'] ?? {}) as { queries?: Query[] }
  let queries: Query[] = body.queries?.length ? body.queries : [{}]
  for (const group of groups) queries = multiply(queries, group)

  // A field set both at the top and in a branch would collide: it moves into
  // every branch, with its `and:` operator.
  const inQueries = new Set(queries.flatMap((q) => Object.keys(q)))
  const moved: Query = {}
  for (const key of Object.keys(params)) {
    if (key === 'body' || key === 'operator' || !inQueries.has(key)) continue
    moved[key] = params[key]
    delete params[key]
  }
  if (Object.keys(moved).length) {
    const ops = operatorList(params)
    const movedOps = ops.filter((op) => op.startsWith('and:') && op.slice(4) in moved)
    const keptOps = ops.filter((op) => !movedOps.includes(op))
    if (movedOps.length) moved['operator'] = movedOps.length === 1 ? movedOps[0] : movedOps
    if (keptOps.length) params['operator'] = keptOps.length === 1 ? keptOps[0] : keptOps
    else delete params['operator']
    queries = queries.map((q) => mergeQuery(moved, q))
  }
  params['body'] = { ...body, queries }
}

/** True when the search uses a filter that needs the other board's field. */
export function needsBoardFieldParity(params: Params): boolean {
  const copy = JSON.parse(JSON.stringify(params)) as Params
  applyBoardFieldParity(copy)
  return JSON.stringify(copy) !== JSON.stringify(params)
}
