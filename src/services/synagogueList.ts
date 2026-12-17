import { AdminSettingModel } from '../models/AdminSetting.js'

/**
 * Changes Andy makes to the Walk to Shul list in Admin > City Pages > Walk to
 * Shul. The 131 built-in synagogues live in the website repo
 * (src/data/synagogues); this setting only holds what changed: synagogues
 * added, edits to built-in ones, and ones hidden. Stored in admin setting
 * `synagogue_list`.
 */
export const SYNAGOGUE_LIST_KEY = 'synagogue_list'

export const SHUL_COUNTIES = ['Palm Beach', 'Broward', 'Miami-Dade', 'Martin', 'St. Lucie'] as const

export interface AddedShul {
  slug: string
  name: string
  address: string
  lat: number
  lng: number
  county: string
}

export interface ShulEdit {
  name?: string
  address?: string
  lat?: number
  lng?: number
  county?: string
}

export interface SynagogueList {
  added: AddedShul[]
  edits: Record<string, ShulEdit>
  hidden: string[]
}

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/
// "7900 Montoya Cir N, Boca Raton, FL 33433": the website reads the city from the part before ", FL".
const ADDRESS = /^[^,]+,\s*[^,]+,\s*FL\s+\d{5}$/
// Treasure Coast to Miami-Dade, with room to spare.
const inArea = (lat: number, lng: number) => lat >= 24.4 && lat <= 28.2 && lng >= -81.9 && lng <= -79.8

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '')
const coord = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN)

/** Plain-words problems with a list; empty when it can be saved. */
export function synagogueListProblems(raw: unknown): string[] {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>
  const out: string[] = []
  const slugs = new Set<string>()
  for (const a of Array.isArray(src['added']) ? src['added'] : []) {
    const name = str(a?.name) || 'A new synagogue'
    if (!str(a?.name)) out.push('Every synagogue needs a name.')
    if (!SLUG.test(str(a?.slug))) out.push(`${name}: the web address can only use letters, numbers and dashes.`)
    if (slugs.has(str(a?.slug))) out.push(`${name}: two synagogues have the same web address.`)
    slugs.add(str(a?.slug))
    if (!ADDRESS.test(str(a?.address))) out.push(`${name}: write the address like "7900 Montoya Cir N, Boca Raton, FL 33433".`)
    if (!inArea(coord(a?.lat), coord(a?.lng))) out.push(`${name}: the map location is outside South Florida. Look it up again.`)
    if (!SHUL_COUNTIES.includes(str(a?.county) as (typeof SHUL_COUNTIES)[number])) out.push(`${name}: pick a county.`)
  }
  for (const [slug, e] of Object.entries((src['edits'] ?? {}) as Record<string, any>)) {
    if (e?.address !== undefined && !ADDRESS.test(str(e.address))) out.push(`${slug}: write the address like "7900 Montoya Cir N, Boca Raton, FL 33433".`)
    if ((e?.lat !== undefined || e?.lng !== undefined) && !inArea(coord(e?.lat), coord(e?.lng))) out.push(`${slug}: the map location is outside South Florida.`)
    if (e?.name !== undefined && !str(e.name)) out.push(`${slug}: the name can't be blank.`)
  }
  return out
}

export function normalizeSynagogueList(raw: unknown): SynagogueList {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>
  const added: AddedShul[] = (Array.isArray(src['added']) ? src['added'] : [])
    .map((a: any) => ({
      slug: str(a?.slug, 120),
      name: str(a?.name),
      address: str(a?.address),
      lat: coord(a?.lat),
      lng: coord(a?.lng),
      county: str(a?.county),
    }))
    .filter((a: AddedShul) => SLUG.test(a.slug) && a.name && ADDRESS.test(a.address) && inArea(a.lat, a.lng))
  const edits: Record<string, ShulEdit> = {}
  for (const [slug, e] of Object.entries((src['edits'] ?? {}) as Record<string, any>)) {
    if (!SLUG.test(slug)) continue
    const edit: ShulEdit = {}
    if (str(e?.name)) edit.name = str(e.name)
    if (ADDRESS.test(str(e?.address))) edit.address = str(e.address)
    if (inArea(coord(e?.lat), coord(e?.lng))) {
      edit.lat = coord(e.lat)
      edit.lng = coord(e.lng)
    }
    if (SHUL_COUNTIES.includes(str(e?.county) as (typeof SHUL_COUNTIES)[number])) edit.county = str(e.county)
    if (Object.keys(edit).length) edits[slug] = edit
  }
  const hidden = [...new Set((Array.isArray(src['hidden']) ? src['hidden'] : []).map((s: unknown) => str(s, 120)))].filter(
    (s) => SLUG.test(s),
  )
  return { added, edits, hidden }
}

export async function getSynagogueList(): Promise<SynagogueList> {
  const record = await AdminSettingModel.findOne({ key: SYNAGOGUE_LIST_KEY }).lean()
  return normalizeSynagogueList(record?.value)
}

export async function saveSynagogueList(raw: unknown, updatedBy?: string): Promise<SynagogueList> {
  const value = normalizeSynagogueList(raw)
  await AdminSettingModel.findOneAndUpdate({ key: SYNAGOGUE_LIST_KEY }, { value, updatedBy }, { upsert: true })
  return value
}
