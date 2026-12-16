/** Pure helpers for mlsValues.ts (no config, so tests can import them). */

export type FieldSpec = {
  /** Repliers aggregate path; its buckets are the values. */
  aggregate: string
  /** Narrow by the typed text on this field (contains:). Omit for full lists. */
  searchField?: string
}

export const MLS_VALUE_FIELDS = {
  city: { aggregate: 'address.city' },
  zip: { aggregate: 'address.zip' },
  mlsArea: { aggregate: 'raw.MLSAreaMajor' },
  subdivision: { aggregate: 'raw.SubdivisionName', searchField: 'raw.SubdivisionName' },
  // The search's streetName param matches address.streetName exactly.
  street: { aggregate: 'address.streetName', searchField: 'raw.StreetName' },
  officeName: { aggregate: 'raw.ListOfficeName', searchField: 'raw.ListOfficeName' },
  officeId: { aggregate: 'raw.ListOfficeMlsId', searchField: 'raw.ListOfficeMlsId' },
} satisfies Record<string, FieldSpec>

export type MlsValueField = keyof typeof MLS_VALUE_FIELDS
export type MlsValue = { value: string; count: number }

export function isMlsValueField(v: unknown): v is MlsValueField {
  return typeof v === 'string' && Object.prototype.hasOwnProperty.call(MLS_VALUE_FIELDS, v)
}

/** Typed text safe to send as a contains: value. */
export function cleanQuery(q: unknown): string {
  if (typeof q !== 'string') return ''
  return q.replace(/[^0-9A-Za-z .'&-]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 40)
}

/** Buckets at a dotted path of a Repliers aggregates object. */
export function bucketsAt(aggregates: unknown, path: string): MlsValue[] {
  let node: unknown = aggregates
  for (const key of path.split('.')) {
    if (!node || typeof node !== 'object') return []
    node = (node as Record<string, unknown>)[key]
  }
  if (!node || typeof node !== 'object') return []
  return Object.entries(node as Record<string, unknown>)
    .map(([value, count]) => ({ value: value.trim(), count: Number(count) || 0 }))
    .filter((v) => v.value && v.count > 0 && !/^(null|undefined|none|n\/a)$/i.test(v.value))
}

/** Alphabetical (numbers in order), the way agents scan a pick list. */
export function sortValues(values: MlsValue[]): MlsValue[] {
  return [...values].sort((a, b) => a.value.localeCompare(b.value, 'en', { numeric: true, sensitivity: 'base' }))
}

