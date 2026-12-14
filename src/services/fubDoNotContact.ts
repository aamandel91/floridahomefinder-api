/**
 * Is this email in Follow Up Boss's "Do Not Contact" pond? (Andy 2026-12-14:
 * the Friday open house email skips anyone in that pond.) Read-only, its own
 * key (FUB_API_KEY) so the legacy FUB sync stays off. Ponds whose name says
 * "do not contact" count; looked up once per run.
 */
const BASE = 'https://api.followupboss.com/v1'

export function fubConfigured(): boolean {
  return Boolean(process.env['FUB_API_KEY'])
}

async function fub<T>(path: string): Promise<T> {
  const key = process.env['FUB_API_KEY'] || ''
  const res = await fetch(`${BASE}${path}`, {
    headers: {
      Authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}`,
      Accept: 'application/json',
    },
  })
  if (!res.ok) throw new Error(`FUB ${path.split('?')[0]} ${res.status}`)
  return (await res.json()) as T
}

/** Pond ids named like "Do Not Contact". */
export async function doNotContactPondIds(): Promise<Set<number>> {
  const data = await fub<{ ponds?: Array<{ id: number; name?: string }> }>('/ponds?limit=100')
  return new Set((data.ponds || []).filter((p) => /do\s*not\s*contact|\bdnc\b/i.test(p.name || '')).map((p) => p.id))
}

/** True when any FUB person with exactly this email sits in one of the ponds. */
export async function inDoNotContactPond(email: string, pondIds: Set<number>): Promise<boolean> {
  if (!pondIds.size) return false
  const want = email.trim().toLowerCase()
  const data = await fub<{ people?: Array<{ assignedPondId?: number | null; emails?: Array<{ value?: string }> }> }>(
    `/people?email=${encodeURIComponent(want)}&fields=id,emails,assignedPondId&limit=10`,
  )
  return (data.people || []).some(
    (p) =>
      p.assignedPondId != null &&
      pondIds.has(p.assignedPondId) &&
      (p.emails || []).some((e) => (e.value || '').trim().toLowerCase() === want),
  )
}
