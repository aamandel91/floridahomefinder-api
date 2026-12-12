/**
 * Address-based listing deduplication.
 *
 * Repliers returns the same physical property from multiple MLS boards with
 * different mlsNumbers. This helper normalizes the address key so those
 * duplicates collapse to one row before display and counting.
 */

const SUFFIX_EXPAND: Record<string, string> = {
  ct: 'court',
  court: 'court',
  st: 'street',
  str: 'street',
  street: 'street',
  ave: 'avenue',
  av: 'avenue',
  avenue: 'avenue',
  blvd: 'boulevard',
  boulevard: 'boulevard',
  bl: 'boulevard',
  dr: 'drive',
  drive: 'drive',
  ln: 'lane',
  lane: 'lane',
  rd: 'road',
  road: 'road',
  way: 'way',
  wy: 'way',
  cir: 'circle',
  circle: 'circle',
  crl: 'circle',
  pt: 'point',
  point: 'point',
  pl: 'place',
  place: 'place',
  trail: 'trail',
  trl: 'trail',
}

function normalizeAddressPart(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value.toLowerCase().trim()
}

function normalizeStreetSuffix(suffix: string): string {
  if (!suffix) return ''
  const normalized = suffix.replace(/[^a-z]/g, '').toLowerCase().trim()
  return SUFFIX_EXPAND[normalized] ?? normalized
}

function addressDedupeKey(listing: unknown, includeUnit: boolean): string | null {
  const addr = (listing as Record<string, unknown>)?.['address'] as Record<string, unknown> | undefined
  if (!addr) return null

  const streetNumber = normalizeAddressPart(addr['streetNumber'])
  const streetName = normalizeAddressPart(addr['streetName'])
  const streetSuffix = normalizeAddressPart(addr['streetSuffix'])
  const unitNumber = normalizeAddressPart(addr['unitNumber'])
  const zip = normalizeAddressPart(addr['zip'])

  if (!streetNumber || !streetName || !zip) return null

  const parts = [streetNumber, streetName, normalizeStreetSuffix(streetSuffix)]
  if (includeUnit && unitNumber) parts.push(unitNumber)
  parts.push(zip)
  return parts.join('|')
}

export interface DedupeOptions {
  /** Include unit number in the dedupe key (default true). */
  includeUnit?: boolean
}

/**
 * Return a new array with duplicate physical addresses collapsed to the first
 * occurrence. Listings without a usable address are kept as-is.
 */
export function dedupeListingsByAddress<T>(
  listings: T[],
  opts: DedupeOptions = {}
): T[] {
  const includeUnit = opts.includeUnit !== false
  const seen = new Set<string>()
  const deduped: T[] = []

  for (const listing of listings) {
    const key = addressDedupeKey(listing, includeUnit)
    if (!key) {
      deduped.push(listing)
      continue
    }
    if (seen.has(key)) continue
    seen.add(key)
    deduped.push(listing)
  }

  return deduped
}
