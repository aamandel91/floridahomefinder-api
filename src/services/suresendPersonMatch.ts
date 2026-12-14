/**
 * Helpers for matching and updating SureSend people without clobbering data.
 *
 * SureSend docs (People API guide):
 * - `GET /people?email=` is a partial, case-insensitive match, so the first
 *   row is not necessarily the visitor. Only an exact email match counts.
 * - `PUT /people/{id}` with `phones` or `emails` REPLACES every existing
 *   entry of that type. To add a phone we must send the full list.
 */

type ContactEntry = { value?: unknown; type?: unknown; isPrimary?: unknown }

function entryValues(list: unknown): string[] {
  if (!Array.isArray(list)) return []
  return list
    .map((entry) => {
      if (typeof entry === 'string') return entry
      const e = entry as (ContactEntry & { email?: unknown }) | null
      const value = e?.value ?? e?.email
      return typeof value === 'string' ? value : ''
    })
    .filter(Boolean)
}

/** True when the person row carries exactly this email (case-insensitive). */
export function personHasEmail(row: unknown, email: string): boolean {
  const wanted = email.trim().toLowerCase()
  if (!wanted || !row || typeof row !== 'object') return false
  const record = row as Record<string, unknown>
  const candidates = [
    ...entryValues(record.emails),
    ...entryValues(record.email_addresses),
    ...(typeof record.email === 'string' ? [record.email] : []),
  ]
  return candidates.some((value) => value.trim().toLowerCase() === wanted)
}

function phoneDigits(value: string): string {
  const digits = value.replace(/\D/g, '')
  // Treat +1XXXXXXXXXX and XXXXXXXXXX as the same US number.
  return digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits
}

export type PersonPhone = { value: string; type?: string; isPrimary?: boolean }

/** Read a person's phones as the API shape we can send back on PUT. */
export function readPersonPhones(row: unknown): PersonPhone[] {
  if (!row || typeof row !== 'object') return []
  const list = (row as Record<string, unknown>).phones
  if (!Array.isArray(list)) {
    const single = (row as Record<string, unknown>).phone
    return typeof single === 'string' && single.trim()
      ? [{ value: single.trim(), isPrimary: true }]
      : []
  }
  return list
    .map((entry): PersonPhone | null => {
      if (typeof entry === 'string') return entry.trim() ? { value: entry.trim() } : null
      const e = entry as ContactEntry | null
      if (typeof e?.value !== 'string' || !e.value.trim()) return null
      return {
        value: e.value.trim(),
        ...(typeof e.type === 'string' ? { type: e.type } : {}),
        ...(e.isPrimary === true || e.isPrimary === 1 ? { isPrimary: true } : {}),
      }
    })
    .filter((p): p is PersonPhone => p !== null)
}

/**
 * Phones to send on PUT so a new number is added without deleting existing
 * ones. Returns undefined when the number is already on file (send nothing).
 */
export function phonesForUpdate(
  existing: PersonPhone[],
  newPhone: string | undefined,
): PersonPhone[] | undefined {
  const phone = newPhone?.trim()
  if (!phone) return undefined
  const digits = phoneDigits(phone)
  if (!digits) return undefined
  if (existing.some((p) => phoneDigits(p.value) === digits)) return undefined
  const hasPrimary = existing.some((p) => p.isPrimary)
  return [
    ...existing,
    { value: phone, type: 'mobile', ...(hasPrimary ? {} : { isPrimary: true }) },
  ]
}

export type PersonRelationship = { personId?: string; emails: string[]; name?: string; type?: string }

/** Household relations who should get a copy of a lead's alerts. */
const HOUSEHOLD_TYPE = /spouse|partner|husband|wife|fianc|co-?buyer|significant/i

/**
 * Read a person's relationships (spouse, partner…). The partner API's shape
 * is not documented, so accept snake_case and camelCase ids and inline emails.
 * `present` says whether the record carried a relationships list at all.
 */
export function readRelationships(row: unknown): { present: boolean; list: PersonRelationship[] } {
  if (!row || typeof row !== 'object') return { present: false, list: [] }
  const record = row as Record<string, unknown>
  const raw = record.relationships ?? (record.data as Record<string, unknown> | undefined)?.relationships
  if (!Array.isArray(raw)) return { present: false, list: [] }
  const list: PersonRelationship[] = []
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue
    const e = entry as Record<string, unknown>
    const related = (e.person ?? e.relatedPerson ?? e.related_person) as Record<string, unknown> | undefined
    const pick = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
    const type = pick(e.relationship_type) ?? pick(e.relationshipType) ?? pick(e.type)
    if (type && !HOUSEHOLD_TYPE.test(type)) continue
    const emails = [
      ...entryValues(e.emails),
      ...entryValues(e.email_addresses),
      ...(typeof e.email === 'string' ? [e.email] : []),
      ...entryValues(related?.emails),
      ...(typeof related?.email === 'string' ? [related.email] : []),
    ].map((s) => s.trim().toLowerCase()).filter(Boolean)
    list.push({
      personId: pick(e.person_id) ?? pick(e.personId) ?? pick(e.related_person_id) ?? pick(e.relatedPersonId) ?? pick(related?.id),
      emails,
      name: pick(e.name) ?? pick(related?.name) ?? pick(related?.full_name),
      type,
    })
  }
  return { present: true, list }
}

/** First email on a person row. */
export function primaryEmail(row: unknown): string | undefined {
  if (!row || typeof row !== 'object') return undefined
  const record = row as Record<string, unknown>
  const all = [
    ...(typeof record.email === 'string' ? [record.email] : []),
    ...entryValues(record.emails),
    ...entryValues(record.email_addresses),
  ]
  return all.map((s) => s.trim().toLowerCase()).find(Boolean)
}

/** Tag names from a person row (strings or {name} objects). */
export function readTagNames(raw: unknown): string[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((t) => (typeof t === 'string' ? t : t && typeof t === 'object' ? (t as { name?: unknown }).name : undefined))
    .filter((t): t is string => typeof t === 'string' && !!t.trim())
}
