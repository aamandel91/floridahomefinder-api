/**
 * Decide whether a /listings/search call can be answered from the ES copy of
 * the active listings instead of Repliers, and translate it when it can.
 *
 * Allowlist, not denylist: any parameter, field, sort or value not listed here
 * sends the search to Repliers, so a filter ES does not know is never ignored.
 */

import { parseRepliersMap } from '../../lib/polygonSearch.js'
import { CONDITION_FIELDS } from '../listingCondition.js'

/** Search params ES answers exactly (buildHistogramQuery applies each). */
const FILTER_KEYS = new Set([
  'boardId',
  'status',
  'standardStatus',
  'type',
  'class',
  'city',
  'zip',
  'area',
  'neighborhood',
  'minPrice',
  'maxPrice',
  'minBeds',
  'maxBeds',
  'maxBedsPlus',
  'minBaths',
  'propertyType',
  'style',
  'map',
  // More Filters / agent widget (checked against Repliers on Weston, Dec 15 2026)
  'minSqft',
  'maxSqft',
  'minYearBuilt',
  'maxYearBuilt',
  'minLotSizeSqft',
  'maxLotSizeSqft',
  'minGarageSpaces',
  'minParkingSpaces',
  'minListDate',
  'lastPriceChangeType',
  'minPriceChangeDateTime',
  'minOpenHouseDate',
  'maxOpenHouseDate',
  'raw.PoolPrivateYN',
  'raw.WaterfrontYN',
  'raw.PropertySubType',
  'raw.PropertyType',
])

/**
 * MLS raw fields the copy indexes as written (comma-joined strings) so More
 * Filters can run on ES. Values follow Repliers: plain = exact, `contains:` =
 * case-insensitive substring, `not:` = exclude, `notContains:` only with
 * `operator=and:raw.<field>`. Filter-only: never part of a listing response.
 */
export const ES_FILTER_RAW_FIELDS = [
  'InteriorFeatures', 'ExteriorFeatures', 'CommunityFeatures', 'AssociationAmenities',
  'Appliances', 'LotFeatures', 'PatioAndPorchFeatures', 'PoolFeatures', 'View',
  'WaterfrontFeatures', 'SeniorCommunityYN', 'PetsAllowedYN', 'PetsAllowed',
  'SpecialListingConditions', 'Furnished', 'EntryLevel', 'StoriesTotal',
  'NewConstructionYN', 'AssociationYN', 'CustomProperty_Restrictions',
  'CustomProperty_StormProtection', 'CustomProperty_MembershipRequiredYN',
  // docVersion 6: the fields the other MLS board uses for the same fact
  // (repliers/boardFieldParity.ts), so those searches stay on ES.
  'Stories', 'Levels', 'SecurityFeatures', 'Fencing', 'RoomType', 'ListingTerms',
] as const
const FILTER_RAW = new Set<string>(ES_FILTER_RAW_FIELDS)
const PARITY_RAW = new Set<string>(['Stories', 'Levels', 'SecurityFeatures', 'Fencing', 'RoomType', 'ListingTerms'])
const RAW_VALUE_PREFIX = /^([a-z]+):/i
const RAW_VALUE_PREFIXES = new Set(['contains', 'notContains', 'not'])

/** Docs written before these fields were indexed can't answer them. */
export const FILTER_DOC_VERSION = 5
/** Docs that also carry the other board's fields (PARITY_RAW). */
export const PARITY_DOC_VERSION = 6

/** Keys a board-parity OR branch (`body.queries`) may hold on ES. */
const BRANCH_KEYS = new Set(['minParkingSpaces', 'minGarageSpaces', 'operator'])

const NUMBER_KEYS = [
  'minSqft', 'maxSqft', 'minYearBuilt', 'maxYearBuilt', 'minLotSizeSqft',
  'maxLotSizeSqft', 'minGarageSpaces', 'minParkingSpaces',
]
const DATE_KEYS = ['minListDate', 'minPriceChangeDateTime', 'minOpenHouseDate', 'maxOpenHouseDate']
const YES_NO_RAW_KEYS = ['raw.PoolPrivateYN', 'raw.WaterfrontYN']

/** Params that shape the response, not which homes match. */
const CONTROL_KEYS = new Set([
  'pageNum',
  'resultsPerPage',
  'sortBy',
  'listings',
  'fields',
  'displayInternetEntireListing',
  'mapOperator',
])

/** Repliers sortBy → ES sort. createdOn is the MLS entry time. */
const SORTS: Record<string, object[]> = {
  createdOnDesc: [
    { listingEntryDate: { order: 'desc', missing: '_last' } },
    { listDate: { order: 'desc', missing: '_last' } },
  ],
  updatedOnDesc: [{ updatedOn: { order: 'desc', missing: '_last' } }],
  listPriceAsc: [{ listPrice: { order: 'asc', missing: '_last' } }],
  listPriceDesc: [{ listPrice: { order: 'desc', missing: '_last' } }],
  bedsDesc: [
    { 'details.numBedrooms': { order: 'desc', missing: '_last' } },
    { listingEntryDate: { order: 'desc', missing: '_last' } },
  ],
}

/** Listing fields an ES doc stores (top-level names). */
export const ES_STORED_FIELDS = new Set([
  'mlsNumber', 'boardId', 'status', 'lastStatus', 'standardStatus', 'type',
  'class', 'listPrice', 'listDate', 'soldPrice', 'soldDate', 'daysOnMarket',
  'originalPrice', 'listPriceLog', 'address', 'map', 'details', 'images',
  'imagesScore', 'photoCount', 'openHouse', 'estimate', 'lot', 'agents',
  'office', 'timestamps', 'updatedOn', 'permissions', 'duplicates',
])

/** The only raw.* keys the copy keeps (card badges + seller display flags). */
export const ES_STORED_RAW_FIELDS = [
  'DelayedMarketingYN',
  'InternetEntireListingDisplayYN',
  'InternetAddressDisplayYN',
  'InternetAutomatedValuationDisplayYN',
  'VirtualTourURLBranded',
  'VirtualTourURLUnbranded',
  'BathroomsFull',
  'ListingTerms',
  'PoolPrivateYN',
  'WaterfrontYN',
  'PropertySubType',
  'PropertyType',
] as const
const STORED_RAW = new Set<string>(ES_STORED_RAW_FIELDS)

const CLASS_VALUES: Record<string, string> = {
  condo: 'CondoProperty',
  residential: 'ResidentialProperty',
  commercial: 'CommercialProperty',
}

export interface EsSearchPlan {
  filters: Record<string, unknown>
  /** Lowest docVersion every searched doc needs. */
  minDocVersion?: number
  sort: object[]
  from: number
  size: number
}

function hasValue(value: unknown): boolean {
  if (value == null || value === '') return false
  if (Array.isArray(value)) return value.length > 0
  return true
}

function list(value: unknown): string[] {
  if (value == null || value === '') return []
  return (Array.isArray(value) ? value : String(value).split(','))
    .map((v) => String(v).trim())
    .filter(Boolean)
}

/** Raw filter values: a string is one value (`contains:,Washer` has a comma). */
export function rawValues(value: unknown): string[] {
  if (value == null || value === '') return []
  return (Array.isArray(value) ? value : [value]).map((v) => String(v).trim()).filter(Boolean)
}

function fieldStored(field: string): boolean {
  const name = field.trim()
  if (!name) return true
  if (name.startsWith('raw.')) return STORED_RAW.has(name.slice(4))
  if (name === CONDITION_FIELDS || name.startsWith(`${CONDITION_FIELDS}.`)) return true
  const capped = name.match(/^([A-Za-z0-9_]+)\[\d+\]$/)
  const top = (capped ? capped[1]! : name).split('.')[0]!
  return ES_STORED_FIELDS.has(top)
}

/** Translate Repliers class names; null when one is unknown. */
export function esClassValues(value: unknown): string[] | null {
  const out: string[] = []
  for (const v of list(value)) {
    const mapped = CLASS_VALUES[v.toLowerCase()]
    if (!mapped) return null
    out.push(mapped)
  }
  return out
}

/**
 * The ES query for a Repliers-shaped search, or null when Repliers must
 * answer it (unknown param, unstored field, other sort, non-active status).
 */
/**
 * The raw.* keys of a filter set, or null when one of them (or its operator)
 * is something the copy can't answer the way Repliers does.
 */
function rawFilterKeys(params: Record<string, unknown>): string[] | null {
  const rawKeys = Object.keys(params).filter(
    (key) => key.startsWith('raw.') && FILTER_RAW.has(key.slice(4)) && hasValue(params[key]),
  )
  // operator=and:raw.<field> ANDs that field's values (No Leasing).
  const andFields = new Set<string>()
  for (const op of list(params['operator'])) {
    const field = op.match(/^and:(raw\.[A-Za-z_]+)$/)?.[1]
    if (!field || !FILTER_RAW.has(field.slice(4))) return null
    andFields.add(field)
  }
  for (const key of rawKeys) {
    for (const v of rawValues(params[key])) {
      const prefix = v.match(RAW_VALUE_PREFIX)?.[1]
      if (prefix && !RAW_VALUE_PREFIXES.has(prefix)) return null
      if (prefix === 'notContains' && !andFields.has(key)) return null
    }
  }
  if ([...andFields].some((f) => !rawKeys.includes(f))) return null
  return rawKeys
}

/** Board-parity OR branches (`body.queries`) ES can answer, else null. */
function parityBranches(body: unknown): Array<Record<string, unknown>> | null {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return null
  const { queries, ...rest } = body as Record<string, unknown>
  if (Object.keys(rest).length || !Array.isArray(queries) || !queries.length) return null
  const branches: Array<Record<string, unknown>> = []
  for (const branch of queries) {
    if (!branch || typeof branch !== 'object' || Array.isArray(branch)) return null
    const b = branch as Record<string, unknown>
    for (const [key, value] of Object.entries(b)) {
      if (!hasValue(value)) continue
      if (key.startsWith('raw.') ? !FILTER_RAW.has(key.slice(4)) : !BRANCH_KEYS.has(key)) return null
    }
    for (const key of ['minParkingSpaces', 'minGarageSpaces']) {
      if (hasValue(b[key]) && !Number.isFinite(Number(b[key]))) return null
    }
    if (!rawFilterKeys(b)) return null
    branches.push(b)
  }
  return branches
}

/**
 * The ES query for a Repliers-shaped search, or null when Repliers must
 * answer it (unknown param, unstored field, other sort, non-active status).
 */
export function esSearchPlan(params: Record<string, unknown>): EsSearchPlan | null {
  let branches: Array<Record<string, unknown>> | null = null
  for (const [key, value] of Object.entries(params)) {
    if (!hasValue(value)) continue
    if (key.startsWith('raw.') && FILTER_RAW.has(key.slice(4))) continue
    if (key === 'operator' || key === 'maxMaintenanceFee') continue
    if (key === 'body') {
      branches = parityBranches(value)
      if (!branches) return null
      continue
    }
    if (!FILTER_KEYS.has(key) && !CONTROL_KEYS.has(key)) return null
  }
  const rawKeys = rawFilterKeys(params)
  if (!rawKeys) return null
  if (hasValue(params['maxMaintenanceFee'])) {
    const cap = Number(params['maxMaintenanceFee'])
    if (!Number.isFinite(cap) || cap < 0) return null
  }

  // The copy holds every active listing; off-market rows are partial.
  const statuses = list(params['status'])
  if (statuses.some((s) => s !== 'A')) return null

  if (hasValue(params['class']) && !esClassValues(params['class'])) return null

  // Values ES compares the same way Repliers does; anything else → Repliers.
  for (const key of NUMBER_KEYS) {
    if (hasValue(params[key]) && !Number.isFinite(Number(params[key]))) return null
  }
  for (const key of DATE_KEYS) {
    if (hasValue(params[key]) && Number.isNaN(Date.parse(String(params[key])))) return null
  }
  for (const key of YES_NO_RAW_KEYS) {
    if (!hasValue(params[key])) continue
    const values = list(params[key]).map((v) => v.toLowerCase())
    // "Not yes" (board 177 leaves No blank): every value is not:true.
    if (values.every((v) => v === 'not:true')) continue
    if (values.length !== 1 || !['true', 'false'].includes(values[0]!)) return null
  }
  if (hasValue(params['lastPriceChangeType'])) {
    const values = list(params['lastPriceChangeType'])
    if (values.length !== 1 || !['decrease', 'increase'].includes(values[0]!)) return null
  }
  for (const key of ['raw.PropertySubType', 'raw.PropertyType']) {
    // Exact values or not: exclusions; Repliers operators (contains: …) are not matched here.
    if (list(params[key]).some((v) => /^[a-z]+:/i.test(v) && !v.startsWith('not:'))) return null
  }
  for (const key of ['city', 'zip', 'area', 'neighborhood']) {
    if (list(params[key]).some((v) => /^[a-z]+:/i.test(v) && !v.startsWith('not:'))) return null
  }

  // ES joins several map rings with OR; any other operator goes to Repliers.
  const mapOperator = hasValue(params['mapOperator']) ? String(params['mapOperator']).toUpperCase() : ''
  if (mapOperator && mapOperator !== 'OR') return null
  if (!mapOperator && parseRepliersMap(params['map']).length > 1) return null

  const sortBy = hasValue(params['sortBy']) ? String(params['sortBy']) : 'updatedOnDesc'
  const sortClauses = SORTS[sortBy]
  if (!sortClauses) return null

  const fields = params['fields']
  if (hasValue(fields) && !String(fields).split(',').every(fieldStored)) return null

  const countOnly = params['listings'] === false || params['listings'] === 'false'
  const sizeRaw = Number(params['resultsPerPage'] ?? 100)
  // Repliers serves at most 100 rows a page.
  const size = countOnly ? 0 : Math.min(Math.max(Number.isFinite(sizeRaw) ? Math.floor(sizeRaw) : 100, 1), 100)
  const pageRaw = Number(params['pageNum'] ?? 1)
  const page = Number.isFinite(pageRaw) && pageRaw >= 1 ? Math.floor(pageRaw) : 1

  const filters: Record<string, unknown> = {}
  for (const key of FILTER_KEYS) {
    if (hasValue(params[key])) filters[key] = params[key]
  }
  for (const key of [...rawKeys, 'operator', 'maxMaintenanceFee']) {
    if (hasValue(params[key])) filters[key] = params[key]
  }
  if (branches) filters['queries'] = branches
  filters['status'] = 'A'
  const branchRaw = (branches ?? []).flatMap((b) => Object.keys(b).filter((k) => k.startsWith('raw.')))
  const usesParityFields = [...rawKeys, ...branchRaw].some((k) => PARITY_RAW.has(k.slice(4)))
  const usesNewFields = rawKeys.length > 0 || branchRaw.length > 0 || hasValue(params['maxMaintenanceFee'])
  const minDocVersion = usesParityFields || branches ? PARITY_DOC_VERSION : usesNewFields ? FILTER_DOC_VERSION : null

  return {
    filters,
    ...(minDocVersion ? { minDocVersion } : {}),
    sort: [...sortClauses, { mlsNumber: { order: 'asc' } }],
    from: (page - 1) * (size || 1),
    size,
  }
}
