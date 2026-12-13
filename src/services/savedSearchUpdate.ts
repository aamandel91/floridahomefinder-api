import type { LeadActivity } from './leadActivity.js'

/**
 * Ruuster parity — "saved search updated".
 *
 * When a lead edits the criteria of a saved search, the agent sees the event
 * plus a note spelling out exactly what changed (old value → new value), so
 * they know the lead's intent shifted without opening the search record.
 */

const FIELD_LABELS: Record<string, string> = {
  listingStatus: 'Listing type',
  minPrice: 'Min price',
  maxPrice: 'Max price',
  minBeds: 'Min beds',
  minBaths: 'Min baths',
  minGarageSpaces: 'Min garage',
  minParkingSpaces: 'Min parking',
  maxMaintenanceFee: 'Max maintenance fee',
  city: 'Cities',
  neighborhood: 'Neighborhoods',
  style: 'Styles',
  waterfront: 'Waterfront',
  class: 'Property class',
  zip: 'Zip',
  maxBeds: 'Max beds',
  pool: 'Private pool',
  gated: 'Gated community',
  golf: 'Golf community',
  membership: 'Membership club',
  senior55: '55+ community',
}

export type CriteriaChange = {
  field: string
  label: string
  from: string
  to: string
}

function fmtValue(key: string, value: unknown): string {
  if (value === undefined || value === null || value === '') return '—'
  if (Array.isArray(value)) {
    return value.length ? value.map((v) => fmtValue(key, v)).join(', ') : '—'
  }
  if (key.toLowerCase().includes('price') || key === 'maxMaintenanceFee') {
    const n = Number(value)
    if (Number.isFinite(n)) return `$${n.toLocaleString()}`
  }
  if (key === 'listingStatus') return value === 'rent' ? 'For rent' : 'For sale'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  return String(value)
}

/** Ordered, human-readable diff between two criteria objects. */
export function diffCriteria(
  oldFilters: Record<string, unknown>,
  newFilters: Record<string, unknown>,
): CriteriaChange[] {
  const keys = Object.keys(FIELD_LABELS).filter(
    (k) => k in oldFilters || k in newFilters,
  )
  const changes: CriteriaChange[] = []
  for (const field of keys) {
    const from = fmtValue(field, oldFilters[field])
    const to = fmtValue(field, newFilters[field])
    if (from !== to) {
      changes.push({ field, label: FIELD_LABELS[field] ?? field, from, to })
    }
  }
  // Any non-labelled keys that changed (future filter types).
  const extraKeys = new Set([
    ...Object.keys(oldFilters),
    ...Object.keys(newFilters),
  ])
  for (const field of extraKeys) {
    if (field in FIELD_LABELS) continue
    if (field === 'polygons' || field === 'mapBounds') continue
    const from = fmtValue(field, oldFilters[field])
    const to = fmtValue(field, newFilters[field])
    if (from !== to) changes.push({ field, label: field, from, to })
  }
  return changes
}

export function buildSavedSearchUpdateActivity(input: {
  email: string
  searchName: string
  searchId: string
  changes: CriteriaChange[]
  totalMatchCount?: number
}): LeadActivity {
  const lines = input.changes.map(
    (c) => `• ${c.label}: ${c.from} → ${c.to}`,
  )
  const countLine =
    input.totalMatchCount != null
      ? `\n\nThe updated criteria now match ${input.totalMatchCount.toLocaleString()} homes.`
      : ''
  return {
    email: input.email,
    eventType: 'saved_search_update',
    ruusterEvent: 'lead.saved_search_updated',
    note: {
      subject: `Saved search updated: ${input.searchName}`,
      body: `The lead changed the criteria of saved search “${input.searchName}”:\n\n${lines.join('\n')}${countLine}`,
    },
    metadata: {
      searchId: input.searchId,
      searchName: input.searchName,
      changes: JSON.stringify(
        input.changes.map((c) => ({ field: c.field, from: c.from, to: c.to })),
      ),
      ...(input.totalMatchCount != null
        ? { totalMatchCount: input.totalMatchCount }
        : {}),
    },
  }
}
