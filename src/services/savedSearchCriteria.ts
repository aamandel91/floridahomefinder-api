import { createHash } from 'node:crypto'

/**
 * S-43 idempotency: a saved search is identified by client + criteria.
 * Canonicalize (sorted object keys, no undefined) so the same criteria
 * hash identically regardless of key order, and retries return the
 * existing search instead of creating a duplicate.
 */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, v]) => v !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, canonical(v)]),
    )
  }
  return value
}

export function savedSearchCriteriaKey(input: {
  filters?: Record<string, unknown>
  polygons?: unknown
  mapBounds?: unknown
}): string {
  const normalized = canonical({
    filters: input.filters || {},
    polygons: input.polygons || [],
    mapBounds: input.mapBounds,
  })
  return createHash('sha256').update(JSON.stringify(normalized)).digest('hex')
}
