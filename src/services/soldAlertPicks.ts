/**
 * Pure rules for "Email me when homes here sell" (see soldAlerts.ts): which
 * area a sign-up covers, and which closed sales go in the next email.
 */

export type SoldAlertKind = 'city' | 'zip' | 'neighborhood'

export interface SoldAlertArea {
  kind: SoldAlertKind
  /** City name as the MLS spells it, e.g. "Boca Raton". */
  city?: string
  zip?: string
  /** Approved neighborhood page: /{citySlug}/{slug}. */
  citySlug?: string
  slug?: string
  /** What the email and button call the area, e.g. "Weston" or "33326". */
  label: string
}

export interface SoldAlert extends SoldAlertArea {
  /** areaKey() of the area; one sign-up per area. */
  key: string
  createdAt: Date
  lastSentAt?: Date
  /** MLS numbers already emailed (newest kept). */
  sentMls: string[]
}

export interface SoldHome {
  mlsNumber: string
  soldPrice: number
  closedAt: Date
  addressLine: string
  cityLine: string
  beds?: number
  baths?: number
  sqft?: number
}

/** First email covers only the last week; later ones catch late feed arrivals up to a month back. */
export const FIRST_WINDOW_DAYS = 7
export const WINDOW_DAYS = 30
export const MAX_HOMES = 10
export const MAX_SENT_KEPT = 300

export function areaKey(a: Pick<SoldAlertArea, 'kind' | 'city' | 'zip' | 'citySlug' | 'slug'>): string {
  if (a.kind === 'zip') return `zip:${a.zip}`
  if (a.kind === 'neighborhood') return `neighborhood:${a.citySlug}/${a.slug}`
  return `city:${(a.city || '').toLowerCase()}`
}

/** Checks a sign-up body. Neighborhoods are resolved against approved pages by the caller. */
export function parseSoldAlertArea(body: unknown): Omit<SoldAlertArea, 'label'> | null {
  const b = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
  const kind = str(b['kind'])
  if (kind === 'city') {
    const city = str(b['city'])
    return city && city.length <= 60 ? { kind, city } : null
  }
  if (kind === 'zip') {
    const zip = str(b['zip'])
    const city = str(b['city'])
    if (!/^\d{5}$/.test(zip)) return null
    return city && city.length <= 60 ? { kind, zip, city } : { kind, zip }
  }
  if (kind === 'neighborhood') {
    const citySlug = str(b['citySlug'])
    const slug = str(b['slug'])
    const ok = (s: string) => /^[a-z0-9-]{1,80}$/.test(s)
    return ok(citySlug) && ok(slug) ? { kind, citySlug, slug } : null
  }
  return null
}

/** Homes only: drops commercial, land and lease rows the MLS files as sales. */
export function isHomeSale(raw: Record<string, unknown>): boolean {
  const details = (raw['details'] || {}) as Record<string, unknown>
  const propertyType = String(details['propertyType'] || '')
  return /^Residential/i.test(propertyType) && String(raw['type'] || '').toLowerCase() === 'sale'
}

/** Closing date: board 175's soldDate is the contract day, timestamps.closedDate is the closing. */
export function closingDate(raw: Record<string, unknown>): Date | null {
  const ts = (raw['timestamps'] || {}) as Record<string, unknown>
  const value = ts['closedDate'] || raw['soldDate']
  const d = typeof value === 'string' ? new Date(value) : null
  return d && !Number.isNaN(d.getTime()) ? d : null
}

/** New sales for one subscriber, newest closing first. */
export function pickNewSales(alert: Pick<SoldAlert, 'lastSentAt' | 'sentMls'>, homes: SoldHome[], now: Date): SoldHome[] {
  const days = alert.lastSentAt ? WINDOW_DAYS : FIRST_WINDOW_DAYS
  const since = now.getTime() - days * 86_400_000
  const sent = new Set(alert.sentMls)
  return homes
    .filter((h) => h.closedAt.getTime() >= since && !sent.has(h.mlsNumber))
    .sort((a, b) => b.closedAt.getTime() - a.closedAt.getTime())
}

/** Keeps the newest MLS numbers so the list never grows without end. */
export function mergeSent(sentMls: string[], added: string[]): string[] {
  const all = [...sentMls.filter((m) => !added.includes(m)), ...added]
  return all.slice(-MAX_SENT_KEPT)
}

export function homeDetails(h: SoldHome): string {
  const parts: string[] = []
  if (h.beds) parts.push(`${h.beds} Bed${h.beds === 1 ? '' : 's'}`)
  if (h.baths) parts.push(`${h.baths} Bath${h.baths === 1 ? '' : 's'}`)
  if (h.sqft) parts.push(`${h.sqft.toLocaleString('en-US')} Sq Ft`)
  if (h.sqft && h.soldPrice) parts.push(`$${Math.round(h.soldPrice / h.sqft).toLocaleString('en-US')}/Sq Ft`)
  return parts.join(' · ')
}

export function soldSubject(label: string, count: number): string {
  return count === 1 ? `A home just sold in ${label}` : `${count} homes just sold in ${label}`
}
