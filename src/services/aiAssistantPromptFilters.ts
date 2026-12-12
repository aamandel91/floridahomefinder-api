import { allSubTypes, buildSubTypeFilters } from '../config/subTypes.js'

/**
 * Deterministic prompt → search-param mapping for the AI Assistant (SR-74).
 *
 * Repliers NLP turns a prompt into MLS params, but it silently drops or
 * loosens some criteria the assistant reply then claims were applied:
 *   - "A-rated schools" produced no school filter at all
 *   - "5th floor or higher condos" produced only the condo class
 *   - "Pending homes" produced `status=U` with no `lastStatus`, which mixes
 *     pending, sold and expired listings
 *
 * These helpers run on the user's original prompt after the NLP call and
 * pin every named criterion to a real parameter. They are pure (no I/O) so
 * they can be unit-tested without the Repliers/OpenAI clients.
 */

export type PromptQueryParams = Record<string, unknown>

/** Repliers raw.EntryLevel "at least N": gte: is ignored, so exclude 0..N-1 + null. */
export function entryLevelAtLeast(minFloor: number): string[] {
  const nots = ['not:0']
  for (let i = 1; i < minFloor; i++) nots.push(`not:${i}`)
  nots.push('not:null')
  return nots
}

function minFloorFromPrompt(text: string): number | null {
  const patterns = [
    /\b(\d{1,2})(?:st|nd|rd|th)\s+floor\s*(?:\+|or\s+higher|and\s+up|or\s+above)\b/,
    /\bfloor\s+(\d{1,2})\s*(?:\+|or\s+higher|and\s+up|or\s+above)\b/,
    /\b(\d{1,2})\s*\+\s*floors?\b/,
    /\b(?:at\s+least|above|over)\s+(?:floor|level)\s+(\d{1,2})\b/,
  ]
  for (const pattern of patterns) {
    const m = text.match(pattern)
    if (m) {
      const n = Number(m[1])
      if (Number.isFinite(n) && n >= 1 && n <= 200) return n
    }
  }
  return null
}

function isValidSchoolRating(value: unknown): boolean {
  const n = typeof value === 'number' ? value : Number(value)
  return Number.isFinite(n) && n >= 1 && n <= 10
}

function schoolRatingFromPrompt(text: string): number | null {
  // Explicit score first: "schools rated 9+", "school rating 8"
  const explicit = text.match(
    /\b(?:schools?\s+(?:rated|rating)|rated)\s+(\d{1,2})\s*(?:\+|plus|or\s+(?:higher|above|better))?/
  )
  if (explicit) {
    const n = Number(explicit[1])
    if (Number.isFinite(n) && n >= 1 && n <= 10) return Math.round(n)
  }
  // Same thresholds the site NLP parser uses (nlpSearch FEATURE_MAP), plus
  // common phrasings Repliers NLP still drops ("schools that are A-rated").
  if (
    /\ba[+\-\s]?rated\s+schools?\b/.test(text) ||
    /\bschools?\s+that\s+are\s+a[+\-\s]?rated\b/.test(text) ||
    /\bgrade\s+a[+]?\s+schools?\b/.test(text) ||
    /\ba\+\s+schools?\b/.test(text) ||
    /\btop[-\s]?rated\s+schools?\b/.test(text) ||
    /\bexcellent\s+schools?\b/.test(text) ||
    /\bhighly\s+rated\s+schools?\b/.test(text)
  ) {
    return 8
  }
  if (/\bgood\s+school(?:\s+district)?\b/.test(text)) return 6
  return null
}

function soldWithinFromPrompt(text: string): string | null {
  if (!/\bsold\b/.test(text)) return null
  if (/\btoday\b|\blast\s+24\s+hours\b/.test(text)) return 'lastDay'
  if (/\bthis\s+week\b|\blast\s+week\b|\bpast\s+week\b|\b(?:last|past)\s+7\s+days\b/.test(text)) {
    return 'lastWeek'
  }
  if (/\bthis\s+month\b|\blast\s+month\b|\bpast\s+month\b|\b(?:last|past)\s+30\s+days\b/.test(text)) {
    return 'lastMonth'
  }
  return null
}

const POOL_KEYS = ['swimmingPool', 'amenities', 'raw.PoolPrivateYN'] as const

/**
 * Return a copy of `queryParams` with every filter named in `prompt` mapped
 * to a real parameter. Existing NLP values win except for status, where a
 * named pending/sold intent must narrow the loose `status=U` NLP returns.
 */
export function applyPromptFilters(
  prompt: string,
  queryParams: PromptQueryParams
): PromptQueryParams {
  const text = ` ${prompt.toLowerCase().replace(/\s+/g, ' ')} `
  const out: PromptQueryParams = { ...queryParams }

  // Schools — NLP drops these entirely (or returns 0 / junk). Overwrite any
  // value that is not a real 1–10 rating so the map hits /search/with-schools.
  const schoolRating = schoolRatingFromPrompt(text)
  if (schoolRating != null && !isValidSchoolRating(out['schoolRating'])) {
    out['schoolRating'] = schoolRating
  }

  // Minimum unit floor — NLP sends only e.g. the condo class for this.
  const minFloor = minFloorFromPrompt(text)
  if (minFloor != null && minFloor > 1 && out['raw.EntryLevel'] == null) {
    out['raw.EntryLevel'] = entryLevelAtLeast(minFloor)
  } else if (minFloor === 1 && out['raw.EntryLevel'] == null) {
    out['raw.EntryLevel'] = entryLevelAtLeast(1)
  }

  // Pool — only fill in when NLP produced no pool parameter at all.
  if (/\bpool\b/.test(text) && !POOL_KEYS.some((k) => out[k] != null)) {
    out['amenities'] = ['Pool']
  }

  // Beds / baths — safety net when NLP missed a plain "4 bed / 2 bath".
  if (out['minBeds'] == null) {
    const beds = text.match(/\b(\d{1,2})\s*(?:beds?|bedrooms?|bds?|br)\b/)
    if (beds) out['minBeds'] = Number(beds[1])
  }
  if (out['minBaths'] == null && out['minBathrooms'] == null) {
    const baths = text.match(/\b(\d{1,2})\s*(?:baths?|bathrooms?|ba)\b/)
    if (baths) out['minBaths'] = Number(baths[1])
  }

  // Condo / townhome — NLP often sends `class`, which under-counts inside clubs.
  if (/\bcondos?\b/.test(text) && out['style'] == null) {
    const condo = allSubTypes.find((s) => s.slug === 'condos')
    if (condo) Object.assign(out, buildSubTypeFilters(condo))
    delete out['class']
    out['listingType'] = 'condo'
  } else if (/\btownhomes?\b/.test(text) && out['style'] == null) {
    const townhome = allSubTypes.find((s) => s.slug === 'townhomes')
    if (townhome) Object.assign(out, buildSubTypeFilters(townhome))
    delete out['class']
  }

  // Price cap — "under $500k", "under 500k", "below 1 million".
  if (out['maxPrice'] == null) {
    const cap =
      text.match(/\b(?:under|below|less than|up to|max)\s+\$?\s*([\d,.]+)\s*([km])?\b/) ??
      text.match(/\b(?:under|below)\s+\$?\s*([\d,.]+)\s*(million|mil)\b/)
    if (cap) {
      const raw = cap[1]!.replace(/,/g, '')
      let n = Number(raw)
      const suffix = (cap[2] ?? '').toLowerCase()
      if (suffix === 'k') n *= 1_000
      else if (suffix === 'm' || suffix === 'million' || suffix === 'mil') n *= 1_000_000
      else if (!suffix && n > 0 && n < 10_000) n *= 1_000
      if (Number.isFinite(n) && n > 0) out['maxPrice'] = Math.round(n)
    }
  }

  // Status — pending and sold both arrive from NLP as bare `status=U`.
  // Pin lastStatus so U cannot mix pending, sold and expired together.
  const wantsPending = /\bpending\b|\bunder\s+contract\b/.test(text)
  const wantsSold = /\bsold\b/.test(text)
  if (wantsPending && !wantsSold) {
    out['status'] = 'U'
    out['lastStatus'] = ['Sc', 'Pc']
    delete out['standardStatus']
    delete out['soldWithin']
    delete out['minSoldDate']
  } else if (wantsSold) {
    out['status'] = 'U'
    out['lastStatus'] = 'Sld'
    delete out['standardStatus']
    const soldWithin = soldWithinFromPrompt(text)
    if (soldWithin && out['soldWithin'] == null) {
      out['soldWithin'] = soldWithin
    }
  }

  return out
}

/**
 * Human labels for the parameters actually being sent. The assistant reply
 * may only claim criteria that appear here (SR-74).
 */
export function describeAppliedFilters(
  params: Record<string, string | string[]>
): string[] {
  const labels: string[] = []
  const has = (key: string) => params[key] !== undefined && params[key] !== ''

  if (has('schoolRating') && isValidSchoolRating(params['schoolRating'])) {
    labels.push(`schools rated ${params['schoolRating']}+`)
  }
  if (has('raw.EntryLevel')) labels.push('minimum unit floor')
  if (has('amenities') || has('swimmingPool') || has('raw.PoolPrivateYN')) {
    labels.push('pool')
  }
  if (has('minBeds')) labels.push(`${params['minBeds']}+ beds`)
  if (has('minBaths') || has('minBathrooms')) {
    labels.push(`${params['minBaths'] ?? params['minBathrooms']}+ baths`)
  }
  if (has('clubSlug')) labels.push(`club: ${params['clubSlug']}`)
  if (has('city')) labels.push(`city: ${params['city']}`)
  if (has('neighborhood')) labels.push(`neighborhood: ${params['neighborhood']}`)
  if (has('listingType')) labels.push(`home type: ${params['listingType']}`)
  if (has('maxPrice')) labels.push(`max price $${params['maxPrice']}`)
  if (has('minPrice')) labels.push(`min price $${params['minPrice']}`)
  if (has('style')) labels.push('condo/home style filter')

  const last = ([] as string[]).concat(params['lastStatus'] ?? [])
  if (last.includes('Sld')) {
    labels.push(
      has('soldWithin') ? `sold (${params['soldWithin']})` : 'sold'
    )
  } else if (last.some((s) => s === 'Sc' || s === 'Pc')) {
    labels.push('pending')
  }
  return labels
}
