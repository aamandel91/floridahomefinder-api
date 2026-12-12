/**
 * SEO-08 — honor `fields` on /listings/search.
 * Internal fetch stays full (scrubbing/cache need it); the wire response is
 * projected to the caller's list so city pages don't ship history/details.
 */
type Rec = Record<string, unknown>

function pickPath(source: Rec, target: Rec, path: string[]): void {
  const [head, ...rest] = path
  if (!head || !(head in source)) return
  if (!rest.length) { target[head] = source[head]; return }
  const child = source[head]
  if (!child || typeof child !== 'object' || Array.isArray(child)) return
  const existing = (target[head] && typeof target[head] === 'object' ? target[head] : {}) as Rec
  target[head] = existing
  pickPath(child as Rec, existing, rest)
}

export function projectListingToFields(listing: unknown, fieldsParam?: string | null): unknown {
  if (!fieldsParam?.trim() || !listing || typeof listing !== 'object') return listing
  const out: Rec = {}
  const rawWanted: string[] = []
  for (const rawField of fieldsParam.split(',').map((f) => f.trim()).filter(Boolean)) {
    const capped = rawField.match(/^([A-Za-z0-9_]+)\[(\d+)\]$/)
    if (capped) {
      const value = (listing as Rec)[capped[1]!]
      if (Array.isArray(value)) out[capped[1]!] = value.slice(0, Number(capped[2]))
      continue
    }
    if (rawField.startsWith('raw.')) { rawWanted.push(rawField.slice(4)); continue }
    if (rawField === 'raw') continue // never ship raw (scrubber folds to mlsExtras)
    pickPath(listing as Rec, out, rawField.split('.'))
  }
  // Scrubbed listings carry allowlisted raw.* as mlsExtras.
  if (rawWanted.length) {
    const extras = (listing as Rec)['mlsExtras'] as Rec | undefined
    if (extras) {
      const picked: Rec = {}
      for (const key of rawWanted) if (key in extras) picked[key] = extras[key]
      if (Object.keys(picked).length) out['mlsExtras'] = picked
    }
  }
  return out
}

export function projectSearchResultToFields<T extends { listings?: unknown[] }>(result: T, fieldsParam?: string | null): T {
  if (!fieldsParam?.trim() || !Array.isArray(result?.listings)) return result
  return { ...result, listings: result.listings.map((l) => projectListingToFields(l, fieldsParam)) }
}
