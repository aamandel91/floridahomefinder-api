/**
 * MLS `details.propertyType` values that must never appear on the public
 * site: commercial listings (Andy, 2026-12-16). Covers search, map, PDP,
 * similar homes, alerts, emails, sitemap and aggregates.
 *
 * Boards 175+177 (2026-12-16): class Commercial holds 5,239 active rows, of
 * which 4,964 are these types (the rest are Land / Residential). Another 171
 * Commercial Sale/Lease rows sit in class Residential or Condo, so the rule
 * goes by propertyType, not class. Repliers accepts `propertyType=not:X`.
 *
 * Same pattern as excludedPropertyStyles.ts. A guard test locks this list.
 */

export const EXCLUDED_PROPERTY_TYPES = [
  'Commercial Sale',
  'Commercial Lease',
  'Business Opportunity',
] as const

const EXCLUDED_LOWER = new Set(
  EXCLUDED_PROPERTY_TYPES.map((s) => s.toLowerCase())
)

export function isExcludedPropertyType(propertyType: unknown): boolean {
  const values = Array.isArray(propertyType)
    ? propertyType
    : propertyType != null && propertyType !== ''
      ? [propertyType]
      : []
  return values.some((v) => EXCLUDED_LOWER.has(String(v).toLowerCase()))
}

/** True for a listing row whose details.propertyType is commercial. */
export function isCommercialListing(listing: unknown): boolean {
  if (!listing || typeof listing !== 'object') return false
  const details = (listing as { details?: { propertyType?: unknown } }).details
  return isExcludedPropertyType(details?.propertyType)
}

/**
 * Add `not:Commercial Sale|Commercial Lease|Business Opportunity` to Repliers
 * `propertyType` params. Positive values are kept on purpose: a request for
 * only `Commercial Sale` plus `not:Commercial Sale` returns 0 rows in Repliers
 * (checked 2026-12-16), where stripping it would return every home.
 */
export function applyExcludedPropertyTypes(
  params: Record<string, unknown>
): void {
  const existing = params['propertyType']
  const list: string[] = Array.isArray(existing)
    ? existing.map(String)
    : existing != null && existing !== ''
      ? [String(existing)]
      : []

  for (const t of EXCLUDED_PROPERTY_TYPES) {
    const n = `not:${t}`
    if (!list.includes(n)) list.push(n)
  }

  params['propertyType'] = list
}

function asBucket(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

/**
 * Drop commercial rows and `details.propertyType` aggregate buckets from a
 * Repliers /listings response.
 */
export function scrubExcludedPropertyTypes(body: unknown): void {
  if (!body || typeof body !== 'object') return
  const record = body as { aggregates?: unknown; listings?: unknown[] }

  const tree = record.aggregates as
    | { details?: { propertyType?: unknown }; 'details.propertyType'?: unknown }
    | undefined
  const bucket =
    asBucket(tree?.details?.propertyType) ??
    asBucket(tree?.['details.propertyType'])
  if (bucket) {
    for (const key of Object.keys(bucket)) {
      if (isExcludedPropertyType(key)) delete bucket[key]
    }
  }

  if (Array.isArray(record.listings)) {
    record.listings = record.listings.filter((l) => !isCommercialListing(l))
  }
}
