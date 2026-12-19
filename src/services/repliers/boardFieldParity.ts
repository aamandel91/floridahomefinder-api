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

const CF = 'raw.CommunityFeatures'
const AA = 'raw.AssociationAmenities'
const SF = 'raw.SecurityFeatures'
const EXT = 'raw.ExteriorFeatures'
const STORM = 'raw.CustomProperty_StormProtection'
const RESTRICT = 'raw.CustomProperty_Restrictions'
const has = (field: string, token: string): Query => ({ [field]: `contains:${token}` })
/** Impact glass that is not partial (board 177 spells out Complete / Partial; 175 never does). */
const IMPACT_GLASS_NOT_PARTIAL: Query = {
  [STORM]: ['contains:ImpactGlass', 'notContains:PartialImpactGlass'],
  operator: `and:${STORM}`,
}

/**
 * A token on a comma-list raw field (sent as `contains:Token`, or
 * `notContains:Token` to leave it out) and where else the same fact lives.
 * The site's More Filters, the niche pages and the agents' saved search
 * widget all send one board's spelling; the others are added here.
 * Dec 18 2026 active sales (175 / 177) in comments.
 */
const TOKEN_ALIASES: Array<{ field: string; token: string; also: Query[] }> = [
  // Gated: 10,158 / 1,169 → 177 files it under security features.
  { field: CF, token: 'Gated', also: [has(SF, 'Gated'), { amenities: ['Gated'] }] },
  { field: AA, token: 'Gated', also: [has(CF, 'Gated'), has(SF, 'Gated')] }, // 4,594 / 0
  { field: AA, token: 'Security', also: [has(SF, 'SecurityGuard')] }, // 4,712 / 0
  // Community amenities 177 files under community features, 175 under association amenities.
  { field: CF, token: 'GolfCourseCommunity', also: [has(AA, 'GolfCourse')] }, // 0 / 496
  { field: CF, token: 'Clubhouse', also: [has(AA, 'Clubhouse')] }, // 0 / 1,212
  { field: CF, token: 'Fitness', also: [has(AA, 'Fitness')] }, // 0 / 692
  { field: CF, token: 'Pool', also: [has(AA, 'Pool')] }, // 0 / 1,454
  { field: CF, token: 'TennisCourts', also: [has(AA, 'TennisCourts')] }, // 0 / 630
  { field: CF, token: 'Pickleball', also: [has(AA, 'Pickleball')] },
  { field: CF, token: 'MaintainedCommunity', also: [has(AA, 'MaintenanceGrounds')] }, // 0 / 757
  { field: AA, token: 'MaintenanceGrounds', also: [has(CF, 'MaintainedCommunity')] }, // 3,815 / 0
  { field: CF, token: 'Beach', also: [has(AA, 'BeachAccess'), has(AA, 'BeachRights')] },
  { field: AA, token: 'BeachAccess', also: [has(CF, 'Beach')] }, // 1,370 / 0
  { field: AA, token: 'Boating', also: [has(CF, 'BoatFacilities')] }, // 1,052 / 0
  { field: AA, token: 'Sidewalks', also: [has(CF, 'Sidewalks')] }, // 5,850 / 0
  { field: AA, token: 'Management', also: [has(CF, 'PropertyManagerOnSite')] }, // 5,588 / 0
  // Lot, outside and storm features.
  { field: 'raw.LotFeatures', token: 'FruitTrees', also: [has(EXT, 'FruitTrees')] }, // 967 / 0
  { field: EXT, token: 'FruitTrees', also: [has('raw.LotFeatures', 'FruitTrees')] }, // 0 / 1,630
  { field: 'raw.InteriorFeatures', token: 'Storage', also: [has('raw.RoomType', 'StorageRoom')] },
  { field: EXT, token: 'Storage', also: [has(EXT, 'Shed')] }, // 1,851 / 0
  {
    // 0 / 6,712: board 175 describes the fence in its own Fencing field.
    field: EXT,
    token: 'Fence',
    also: [{ 'raw.Fencing': ['Fenced', 'Full', 'Partial', 'Privacy', 'Backyard', 'FrontYard', 'Perimeter', 'Wood', 'Vinyl', 'ChainLink', 'WroughtIron', 'Masonry', 'Block', 'Security'].map((t) => `contains:${t}`) }],
  },
  { field: EXT, token: 'SecurityHighImpactDoors', also: [has(STORM, 'ImpactResistantDoors')] }, // 0 / 7,407
  { field: EXT, token: 'StormSecurityShutters', also: [has(STORM, 'Shutters')] }, // 0 / 3,067
  // 0 / 2,884: board 175 only says "ImpactGlass", never complete or partial.
  // contains:ImpactGlass alone also matched board 177's PartialImpactGlass.
  { field: STORM, token: 'CompleteImpactGlass', also: [IMPACT_GLASS_NOT_PARTIAL] },
  // More Filters "Complete" (contains:Complete): 0 / 4,256, the same fact on board 175.
  { field: STORM, token: 'Complete', also: [IMPACT_GLASS_NOT_PARTIAL] },
  { field: 'raw.View', token: 'Skyline', also: [has('raw.View', 'City')] }, // 5 / 2,287
  { field: 'raw.View', token: 'City', also: [has('raw.View', 'Skyline')] },
  // Rules and terms.
  { field: RESTRICT, token: 'ShortTermRentalsAllowed', also: [has(RESTRICT, 'DailyRentalsAllowed')] },
  { field: RESTRICT, token: 'DailyRentalsAllowed', also: [has(RESTRICT, 'ShortTermRentalsAllowed')] },
  { field: RESTRICT, token: 'BuyerApprovalRequired', also: [has(RESTRICT, 'AssociationApprovalRequired')] }, // 11,550 / 0
  { field: RESTRICT, token: 'AssociationApprovalRequired', also: [has(RESTRICT, 'BuyerApprovalRequired')] }, // 0 / 1,357
  { field: RESTRICT, token: 'RentalRestriction', also: [has(RESTRICT, 'RentingLimited')] }, // 7,233 / 261
  { field: 'raw.ListingTerms', token: 'OwnerWillCarry', also: [has('raw.ListingTerms', 'OwnerMayCarry')] }, // 231 / 0
]

/** More Filters amenities (`amenities=`) and where else each lives. */
const AMENITY_ALIASES: Record<string, Query[]> = {
  gated: [has(CF, 'Gated'), has(SF, 'Gated')],
  'golf course': [has(CF, 'Golf')],
  security: [has(SF, 'SecurityGuard')],
  'maintenance grounds': [has(CF, 'MaintainedCommunity')], // 3,129 / 0
  'beach access': [has(CF, 'Beach')], // 1,335 / 0
}

/** Exact single values: home levels. */
const VALUE_ALIASES: Array<{ field: string; value: string; also: Query[] }> = [
  { field: 'raw.Levels', value: 'One', also: [{ 'raw.Stories': '1' }] },
  { field: 'raw.Levels', value: 'Two', also: [{ 'raw.Stories': '2' }] },
]

/** Yes/no flags board 177 fills only when yes: "No" means "not yes" (blank included). */
const YES_ONLY_FLAGS = ['raw.PoolPrivateYN', 'raw.NewConstructionYN']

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

const clauseValues = (clause: Query) => Object.entries(clause).flatMap(([field, v]) => asList(v).map((value) => [field, value] as const))

/** Adds `notContains:` exclusions for every place a left-out token lives. */
function excludeAliases(params: Params, also: Query[]): void {
  for (const [field, value] of also.flatMap(clauseValues)) {
    if (field === 'amenities' || !value.startsWith('contains:')) continue
    const out = `notContains:${value.slice('contains:'.length)}`
    const values = asList(params[field])
    if (values.some((v) => same(v, out))) continue
    values.push(out)
    params[field] = values.length === 1 ? values[0] : values
    if (values.length > 1 && !operatorList(params).includes(`and:${field}`)) {
      params['operator'] = [...operatorList(params), `and:${field}`]
    }
  }
}

/** Rewrites board-specific filters into `queries` branches, in place. */
export function applyBoardFieldParity(params: Params): void {
  const groups: Query[][] = []

  const fields = [...new Set(TOKEN_ALIASES.map((rule) => rule.field))]
  for (const field of fields) {
    const values = asList(params[field])
    if (!values.length) continue
    const rules = TOKEN_ALIASES.filter((rule) => rule.field === field)
    const ruleFor = (value: string, prefix: string) =>
      rules.find((rule) => same(value, `${prefix}${rule.token}`))
    // An alias already in the list adds nothing (View City + Skyline).
    const missing = (also: Query[]) =>
      also.filter((clause) => !clauseValues(clause).every(([f, v]) => f === field && values.some((x) => same(x, v))))

    // Left out ("not Gated"): leave it out wherever the other board keeps it.
    for (const value of values) {
      const rule = ruleFor(value, 'notContains:')
      if (rule) excludeAliases(params, rule.also)
    }

    const matched = values.filter((value) => {
      const rule = ruleFor(value, 'contains:')
      return rule && missing(rule.also).length
    })
    if (!matched.length) continue
    const andMode = values.length === 1 || operatorList(params).includes(`and:${field}`)
    if (andMode) {
      // Each token is ANDed with the field's other values: it becomes its own group.
      const rest = values.filter((value) => !matched.includes(value))
      if (rest.length) params[field] = rest.length === 1 ? rest[0] : rest
      else delete params[field]
      for (const value of matched) {
        groups.push([{ [field]: value }, ...missing(ruleFor(value, 'contains:')!.also)])
      }
    } else {
      // Repeated values are an OR: the whole list stays one branch.
      delete params[field]
      const also = matched.flatMap((value) => missing(ruleFor(value, 'contains:')!.also))
      groups.push([{ [field]: values }, ...also])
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

  // Home stories: board 177 mostly fills the per-home Stories field instead.
  const stories = asList(params['raw.StoriesTotal'])
  if (stories.length && params['raw.Stories'] === undefined) {
    delete params['raw.StoriesTotal']
    const value = stories.length === 1 ? stories[0] : stories
    groups.push([{ 'raw.StoriesTotal': value }, { 'raw.Stories': value }])
  }

  const parking = Number(params['minParkingSpaces'])
  if (Number.isInteger(parking) && parking > 0) {
    delete params['minParkingSpaces']
    groups.push([{ minParkingSpaces: parking }, { minGarageSpaces: parking }])
  }

  // Board 177 stores only true: "No" is "not true" (blank included).
  for (const field of YES_ONLY_FLAGS) {
    const flag = asList(params[field])
    if (flag.length === 1 && same(flag[0], 'false')) params[field] = ['not:true', 'not:True']
  }

  // HOA: board 177 almost never fills AssociationYN (910 yes, 0 no), so the
  // fee decides, as on the site's No HOA filter (hoaFeeFilter.ts).
  const hoa = asList(params['raw.AssociationYN'])
  if (hoa.length === 1 && same(hoa[0], 'false')) {
    delete params['raw.AssociationYN']
    params['maxMaintenanceFee'] = 0
  } else if (hoa.length === 1 && same(hoa[0], 'true')) {
    delete params['raw.AssociationYN']
    groups.push([{ 'raw.AssociationYN': 'true' }, { minMaintenanceFee: 1 }])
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

/**
 * Sold dates (Andy, 2026-12-18): board 175's `soldDate` is the contract
 * date, board 177's is the closing; `timestamps.closedDate` is the closing
 * on both. "Sold in the last month" on board 175 found 515 homes by
 * contract date and 4,239 by closing (Dec 18 2026); 2025 closings 49,644
 * vs 49,703 rows, so the closing date is filled almost everywhere.
 * Every sold-date window searches the closing date instead.
 */
export function applyClosingDateWindow(params: Params): void {
  for (const [sold, closed] of [
    ['minSoldDate', 'minClosedDate'],
    ['maxSoldDate', 'maxClosedDate'],
  ] as const) {
    if (params[sold] == null || params[sold] === '') continue
    if (params[closed] == null || params[closed] === '') params[closed] = params[sold]
    delete params[sold]
  }
  // Rows that show a sold date also bring the closing date (see applyClosingDate).
  const fields = params['fields']
  if (typeof fields === 'string' && /(^|,)soldDate(,|$)/.test(fields) && !/(^|,)timestamps(\.closedDate)?(,|$)/.test(fields)) {
    params['fields'] = `${fields},timestamps.closedDate`
  }
}

/** A row's sold date is its closing date, on both boards. */
export function applyClosingDate(listing: { soldDate?: unknown; timestamps?: unknown }): void {
  const closed = (listing.timestamps as { closedDate?: unknown } | null | undefined)?.closedDate
  if (typeof closed === 'string' && closed && closed !== '!scrubbed!' && listing.soldDate) listing.soldDate = closed
}
