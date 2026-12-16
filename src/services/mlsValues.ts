/**
 * Real MLS values for the agent search form (SureSend widget), so an agent
 * picks a city, zip, MLS area, subdivision, street or office that exists
 * instead of typing one (a typo matches no homes).
 *
 * Values come from Repliers aggregates over South Florida listings that are
 * for sale or rent now (Active, Coming Soon, Under Contract, Pending). Short
 * lists (city, zip, MLS area) are fetched whole; long ones (subdivision,
 * street, office) are looked up by what the agent has typed.
 */
import config from '../config.js'
import { SOUTH_FL_MAP } from '../lib/polygonSearch.js'
import { repliersListings } from './instances.js'
import {
  MLS_VALUE_FIELDS,
  bucketsAt,
  cleanQuery,
  sortValues,
  type FieldSpec,
  type MlsValue,
  type MlsValueField,
} from './mlsValueFields.js'

export { isMlsValueField, type MlsValueField } from './mlsValueFields.js'

const FULL_TTL_MS = 24 * 60 * 60 * 1000
const TYPED_TTL_MS = 6 * 60 * 60 * 1000
const MAX_CACHE = 500
const MAX_VALUES = 300
const cache = new Map<string, { expiresAt: number; values: MlsValue[] }>()

export async function mlsFieldValues(field: MlsValueField, rawQuery?: unknown): Promise<MlsValue[]> {
  const spec: FieldSpec = MLS_VALUE_FIELDS[field]
  const q = cleanQuery(rawQuery)
  if (spec.searchField && q.length < 2) return []

  const key = JSON.stringify([field, spec.searchField ? q.toLowerCase() : ''])
  const hit = cache.get(key)
  if (hit && hit.expiresAt > Date.now()) return hit.values

  const params: Record<string, unknown> = {
    aggregates: spec.aggregate,
    listings: false,
    // Both MLS boards (175 + 177), like every listing search.
    boardId: config.settings.defaults.boardId,
    type: ['sale', 'lease'],
    standardStatus: ['Active', 'Coming Soon', 'Active Under Contract', 'Pending'],
    map: SOUTH_FL_MAP,
  }
  if (spec.searchField) params[spec.searchField] = `contains:${q}`
  const result = (await repliersListings.search(params as never)) as { aggregates?: unknown }

  let values = bucketsAt(result.aggregates, spec.aggregate)
  if (spec.searchField) {
    const needle = q.toLowerCase()
    values = values.filter((v) => v.value.toLowerCase().includes(needle))
  }
  values = sortValues(values).slice(0, MAX_VALUES)

  if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value as string)
  cache.set(key, { expiresAt: Date.now() + (spec.searchField ? TYPED_TTL_MS : FULL_TTL_MS), values })
  return values
}
