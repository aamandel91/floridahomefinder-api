/**
 * MLS `details.style` / PropertySubType values that must never appear on the
 * public site (search, map, PDP, sitemap, aggregates).
 *
 * Repliers accepts `style=not:X` exclusions (same pattern as raw.StoriesTotal).
 * Keep in sync with frontend `EXCLUDED_PROPERTY_STYLES` in filter-types.ts.
 */

export const EXCLUDED_PROPERTY_STYLES = [
  'Timeshare',
  'Cabana',
  'Co-Ownership',
  // Not homes: kept out of search and off the site (Andy, 2026-12-17).
  'Boat Slip',
  'Deeded Parking',
] as const

export type ExcludedPropertyStyle = (typeof EXCLUDED_PROPERTY_STYLES)[number]

const EXCLUDED_LOWER = new Set(
  EXCLUDED_PROPERTY_STYLES.map((s) => s.toLowerCase())
)

export function excludedStyleNotParams(): string[] {
  return EXCLUDED_PROPERTY_STYLES.map((s) => `not:${s}`)
}

export function isExcludedPropertyStyle(style: unknown): boolean {
  const values = Array.isArray(style)
    ? style
    : style != null && style !== ''
      ? [style]
      : []
  return values.some((v) => EXCLUDED_LOWER.has(String(v).toLowerCase()))
}

/**
 * Merge `not:Timeshare|Cabana|Co-Ownership` into Repliers `style` params and
 * strip any positive requests for those styles.
 */
export function applyExcludedPropertyStyles(
  params: Record<string, unknown>
): void {
  const existing = params['style']
  const list: string[] = Array.isArray(existing)
    ? existing.map(String)
    : existing != null && existing !== ''
      ? [String(existing)]
      : []

  const kept = list.filter((s) => {
    if (s.startsWith('not:')) return true
    return !EXCLUDED_LOWER.has(s.toLowerCase())
  })

  for (const n of excludedStyleNotParams()) {
    if (!kept.includes(n)) kept.push(n)
  }

  params['style'] = kept
}

function asStyleBucket(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  return value as Record<string, unknown>
}

function styleBucket(aggregates: unknown): Record<string, unknown> | null {
  if (!aggregates || typeof aggregates !== 'object') return null
  const tree = aggregates as {
    details?: { style?: unknown }
    'details.style'?: unknown
  }
  return (
    asStyleBucket(tree.details?.style) ?? asStyleBucket(tree['details.style'])
  )
}

function listingStyleExcluded(listing: unknown): boolean {
  if (!listing || typeof listing !== 'object') return false
  const details = (listing as { details?: { style?: unknown } }).details
  return isExcludedPropertyStyle(details?.style)
}

/**
 * Repliers still returns excluded styles in `details.style` aggregates (and
 * sometimes in listing rows) even when `style=not:` is sent. Drop them here
 * so Timeshare, Cabana, and Co-Ownership never reach the client.
 */
export function scrubExcludedPropertyStyles(body: unknown): void {
  if (!body || typeof body !== 'object') return
  const record = body as {
    aggregates?: unknown
    listings?: unknown[]
  }

  const bucket = styleBucket(record.aggregates)
  if (bucket) {
    for (const key of Object.keys(bucket)) {
      if (isExcludedPropertyStyle(key)) delete bucket[key]
    }
  }

  if (Array.isArray(record.listings)) {
    record.listings = record.listings.filter(
      (listing) => !listingStyleExcluded(listing)
    )
  }
}
