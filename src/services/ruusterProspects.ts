/**
 * Ruuster saved-search prospects for one MLS listing (reverse prospecting).
 *
 * Ruuster's prospects call needs its own listing uuid, and an MLS number only
 * resolves to one through the lookup call (mls:<n> works for the brokerage's
 * own listings only). Both are "lookup" calls: 20 a minute per key, so calls
 * are spaced CALL_GAP_MS apart. Docs: help.ruuster.com/api/properties-lookup,
 * help.ruuster.com/api/properties-prospects. Server-side only (API terms).
 */
import config from '../config.js'

const BASE = 'https://api.ruuster.com/v1'
const CALL_GAP_MS = 3_200
let lastCallAt = 0

export type RuusterProspect = { email: string; name?: string; searchName: string }

export function ruusterEnabled(): boolean {
  return !!(config.reverseProspecting.ruusterApiKey && config.reverseProspecting.ruusterEmail)
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function get<T>(path: string, retried = false): Promise<T> {
  const wait = lastCallAt + CALL_GAP_MS - Date.now()
  if (wait > 0) await sleep(wait)
  lastCallAt = Date.now()
  const res = await fetch(`${BASE}${path}`, {
    headers: {
      'x-api-key': config.reverseProspecting.ruusterApiKey,
      'x-email': config.reverseProspecting.ruusterEmail,
    },
  })
  if (res.status === 429 && !retried) {
    await sleep((Number(res.headers.get('retry-after')) || 5) * 1000)
    return get<T>(path, true)
  }
  if (!res.ok) throw new Error(`Ruuster ${res.status} on ${path.split('?')[0]}`)
  return (await res.json()) as T
}

/** Pure: the prospects worth an agent's call. Exported for tests. */
export function readProspects(body: unknown): RuusterProspect[] {
  const rows = ((body as { data?: { prospects?: unknown[] } })?.data?.prospects || []) as Array<{
    lead?: { email?: string; firstName?: string; lastName?: string }
    searches?: Array<{ name?: string }>
    criteriaFit?: string
  }>
  return rows
    .filter((r) => r.lead?.email && r.criteriaFit !== 'no')
    .map((r) => ({
      email: r.lead!.email!,
      name: [r.lead!.firstName, r.lead!.lastName].filter(Boolean).join(' ') || undefined,
      searchName: r.searches?.[0]?.name || 'saved search',
    }))
}

export async function ruusterProspectsForMls(mlsNumber: string): Promise<RuusterProspect[]> {
  const lookup = await get<{ data?: { properties?: Array<{ propertyId?: string; mlsRecordId?: string }> } }>(
    `/properties/lookup?mlsRecordId=${encodeURIComponent(mlsNumber)}`,
  )
  const props = lookup.data?.properties || []
  const match = props.find((p) => p.mlsRecordId === mlsNumber) || (props.length === 1 ? props[0] : undefined)
  if (!match?.propertyId) return []
  return readProspects(
    await get(`/properties/${encodeURIComponent(match.propertyId)}/prospects?limit=200`),
  )
}
