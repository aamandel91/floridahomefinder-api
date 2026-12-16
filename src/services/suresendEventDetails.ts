import { tenant } from '../config/tenant.config.js'

/**
 * Turns FHF activity into SureSend events the CRM can actually show.
 *
 * SureSend's activity feed prints `message` under the event title and shows
 * "Activity recorded" when it is missing. Its `property` object takes
 * address, price, beds, baths, sqft, url/listingUrl and imageUrl
 * (developers.suresend.ai/reference/createevent). So every event gets a
 * one-line message and, when a listing is involved, the full home: photo,
 * link, price and size, looked up by MLS number when the caller only knew
 * the number.
 */

export type ListingSummary = {
  mlsNumber: string
  /** Full one-line address: "720 Stanton Dr, Weston, FL 33326". */
  address?: string
  street?: string
  city?: string
  state?: string
  zip?: string
  price?: number
  beds?: number
  baths?: number
  sqft?: number
  propertyType?: string
  status?: string
  imageUrl?: string
  url?: string
}

/** Absolute listing URL. /listing/<mls> resolves by MLS number. */
export function listingLink(mlsNumber?: string): string | undefined {
  if (!mlsNumber) return undefined
  const base = tenant.brand.siteUrl.replace(/\/$/, '')
  return `${base}/listing/${encodeURIComponent(mlsNumber)}`
}

function num(v: unknown): number | undefined {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
  return Number.isFinite(n) && n > 0 ? n : undefined
}

function str(v: unknown): string | undefined {
  return typeof v === 'string' && v.trim() ? v.trim() : undefined
}

/**
 * Buyer-facing home type, same rule as the website's homeTypeLabel:
 * details.style is the real type; "Residential" is only the umbrella
 * (every house and condo), so it is never shown on its own.
 */
const STYLE_LABELS: Record<string, string> = {
  'single family residence': 'Single Family Home',
  condominium: 'Condo',
  'stock cooperative': 'Co-op',
  'multi family': 'Multi-Family',
}
const UMBRELLA_TYPES = new Set(['residential', 'residential lease'])

export function homeTypeLabel(style: unknown, propertyType: unknown): string | undefined {
  const first = str(Array.isArray(style) ? style[0] : style)
  if (first) return STYLE_LABELS[first.toLowerCase()] ?? first
  const type = str(propertyType)
  return type && !UMBRELLA_TYPES.has(type.toLowerCase()) ? type : undefined
}

/** Repliers listing -> summary. Pure; exported for tests. */
export function listingSummaryFromRepliers(raw: Record<string, unknown>): ListingSummary | undefined {
  const mlsNumber = str(raw['mlsNumber'])
  if (!mlsNumber) return undefined
  const a = (raw['address'] || {}) as Record<string, unknown>
  const d = (raw['details'] || {}) as Record<string, unknown>
  const streetParts = [
    a['streetNumber'],
    a['streetDirectionPrefix'] || a['streetDirection'],
    a['streetName'],
    a['streetSuffix'],
  ]
    .filter(Boolean)
    .map(String)
  const unit = a['unitNumber'] || a['unitNum']
  if (unit) streetParts.push(`#${unit}`)
  const street = streetParts.join(' ') || undefined
  const city = str(a['city'])
  const state = str(a['state'])
  const zip = str(a['zip'])
  const stateZip = [state, zip].filter(Boolean).join(' ')
  const address = [street, city, stateZip].filter(Boolean).join(', ') || undefined
  const images = raw['images']
  const first = Array.isArray(images) ? images[0] : undefined
  const imageUrl =
    typeof first === 'string' && first
      ? first.startsWith('http')
        ? first
        : `https://cdn.repliers.io/${first}?class=medium`
      : undefined
  const fullBaths = num(d['numBathrooms'])
  const halfBaths = num(d['numBathroomsHalf'])
  return {
    mlsNumber,
    address,
    street,
    city,
    state,
    zip,
    price: num(raw['listPrice']),
    beds: num(d['numBedrooms']),
    baths: fullBaths != null ? fullBaths + (halfBaths ? halfBaths / 2 : 0) : undefined,
    sqft: num(d['sqft']),
    propertyType: homeTypeLabel(d['style'], d['propertyType']),
    status: str(raw['standardStatus']),
    imageUrl,
    url: listingLink(mlsNumber),
  }
}

/** Short cache so one lead clicking around does not refetch the same home. */
const CACHE_TTL_MS = 10 * 60_000
const CACHE_MAX = 500
/** Lead submits wait on this, so keep it short. */
const LOOKUP_TIMEOUT_MS = 3_000
const cache = new Map<string, { at: number; value: ListingSummary | undefined }>()

/** Best-effort listing lookup by MLS number. Never throws. */
export async function fetchListingSummary(mlsNumber: string): Promise<ListingSummary | undefined> {
  const hit = cache.get(mlsNumber)
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value
  let value: ListingSummary | undefined
  try {
    // Lazy import: instances.ts builds the whole service graph.
    const { listingsService } = await import('./instances.js')
    const result = await Promise.race([
      listingsService.single({
        mlsNumber,
      } as Parameters<typeof listingsService.single>[0]),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('listing lookup timeout')), LOOKUP_TIMEOUT_MS).unref?.(),
      ),
    ])
    value = listingSummaryFromRepliers(result as unknown as Record<string, unknown>)
  } catch {
    value = undefined
  }
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string)
  cache.set(mlsNumber, { at: Date.now(), value })
  return value
}

/** Caller-known fields win; lookup fills the gaps. */
export function mergeListing(
  known: Partial<ListingSummary> & { mlsNumber: string },
  looked: ListingSummary | undefined,
): ListingSummary {
  const out: ListingSummary = { ...(looked || { mlsNumber: known.mlsNumber }) }
  // A bare "Residential" from a caller says nothing; keep the looked-up type.
  if (known.propertyType && UMBRELLA_TYPES.has(known.propertyType.trim().toLowerCase())) {
    known = { ...known, propertyType: undefined }
  }
  for (const [k, v] of Object.entries(known)) {
    if (v !== undefined && v !== null && v !== '') (out as Record<string, unknown>)[k] = v
  }
  if (!out.url) out.url = listingLink(out.mlsNumber)
  return out
}

/**
 * Fill in a listing for an event. Looks the home up only when the caller
 * did not already send the photo and size (the listing page sends both).
 */
export async function enrichListing(
  known: Partial<ListingSummary> & { mlsNumber: string },
): Promise<ListingSummary> {
  const complete =
    known.address &&
    known.price &&
    known.imageUrl &&
    known.beds != null &&
    homeTypeLabel(undefined, known.propertyType)
  return mergeListing(known, complete ? undefined : await fetchListingSummary(known.mlsNumber))
}

function money(n: number): string {
  return `$${Math.round(n).toLocaleString('en-US')}`
}

/** "$1,250,000 · 4 bd · 3 ba · 2,400 sq ft · Single Family" */
export function listingFacts(l: Partial<ListingSummary>): string {
  return [
    l.price ? money(l.price) : '',
    l.beds != null ? `${l.beds} bd` : '',
    l.baths != null ? `${l.baths} ba` : '',
    l.sqft ? `${Math.round(l.sqft).toLocaleString('en-US')} sq ft` : '',
    l.propertyType || '',
  ]
    .filter(Boolean)
    .join(' · ')
}

/** SureSend `property` object (documented keys plus MLS extras). */
export function sureSendProperty(l: ListingSummary): Record<string, string | number> {
  const out: Record<string, string | number | undefined> = {
    id: l.mlsNumber,
    mlsNumber: l.mlsNumber,
    address: l.address,
    street: l.street,
    city: l.city,
    state: l.state,
    zipcode: l.zip,
    price: l.price,
    beds: l.beds,
    baths: l.baths,
    sqft: l.sqft,
    propertyType: l.propertyType,
    status: l.status,
    url: l.url,
    listingUrl: l.url,
    imageUrl: l.imageUrl,
  }
  for (const k of Object.keys(out)) if (out[k] === undefined) delete out[k]
  return out as Record<string, string | number>
}

/** Feed line verbs for FHF's event types. */
const VERBS: Record<string, string> = {
  property_view: 'Viewed',
  property_save: 'Saved',
  share: 'Shared',
  email_click: 'Clicked from an email',
  property_inquiry: 'Asked about',
  visited_open_house: 'Signed in at the open house for',
}

/**
 * One-line feed message, e.g.
 * "Viewed 720 Stanton Dr, Weston, FL 33326 — $1,250,000 · 4 bd · 3 ba".
 * Undefined when there is nothing better than the event title.
 */
export function listingEventMessage(type: string, l: Partial<ListingSummary> | undefined): string | undefined {
  if (!l) return undefined
  const where = l.address || (l.mlsNumber ? `MLS ${l.mlsNumber}` : '')
  if (!where) return undefined
  const verb = VERBS[type] || ''
  const facts = listingFacts(l)
  return [verb ? `${verb} ${where}` : where, facts].filter(Boolean).join(' — ')
}

/** Feed line for events with no listing and no note. */
export function fallbackEventMessage(
  type: string,
  metadata: Record<string, string | number | boolean> | undefined,
): string | undefined {
  const campaign = typeof metadata?.['campaign'] === 'string' ? metadata['campaign'] : ''
  switch (type) {
    case 'login': {
      const provider = typeof metadata?.['provider'] === 'string' ? metadata['provider'] : ''
      return `Came back to the site${provider ? ` (signed in with ${provider})` : ''}`
    }
    case 'email_open':
      return campaign ? `Opened an email: ${campaign}` : 'Opened an email'
    case 'email_click':
      return campaign ? `Clicked a link in an email: ${campaign}` : 'Clicked a link in an email'
    default:
      return undefined
  }
}
