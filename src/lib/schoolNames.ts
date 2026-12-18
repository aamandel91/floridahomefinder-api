/**
 * MLS school names (raw.ElementarySchool, raw.MiddleOrJuniorSchool,
 * raw.HighSchool) grouped into one school per attendance zone.
 *
 * Listing agents type these freely, so one school has many spellings:
 * "park trails" / "Park Trails Elem", "Coral Spg Middle" / "coral springs",
 * "Marjory Stoneman Douglas" / "Stoneman;Dougls", "Calusa (Palm Beach)".
 * schoolKey() reduces a spelling to the words that name the school; spellings
 * with the same key in the same county and level are the same school.
 */

export type SchoolLevel = 'elementary' | 'middle' | 'high'

export const SCHOOL_FIELDS: Record<SchoolLevel, string> = {
  elementary: 'ElementarySchool',
  middle: 'MiddleOrJuniorSchool',
  high: 'HighSchool',
}

export const SCHOOL_LEVELS = Object.keys(SCHOOL_FIELDS) as SchoolLevel[]

const LEVEL_WORD: Record<SchoolLevel, string> = { elementary: 'Elementary', middle: 'Middle', high: 'High' }

/** Shorthand agents use, spelled out. */
const SPELL_OUT: Record<string, string> = {
  spg: 'springs',
  spgs: 'springs',
  crk: 'creek',
  sprgs: 'springs',
  dougls: 'douglas',
  hts: 'heights',
  hgts: 'heights',
  bch: 'beach',
  gdns: 'gardens',
  pk: 'park',
  lks: 'lakes',
  ft: 'fort',
  mt: 'mount',
  ctr: 'center',
}

/** Words that only say what kind of school it is; dropped from the end of a name. */
const TRAILING_FILLER = new Set([
  'elementary',
  'elem',
  'el',
  'middle',
  'mid',
  'high',
  'school',
  'sch',
  'schl',
  'community',
  'comm',
  'senior',
  'sr',
  'junior',
  'jr',
])

/** A name with only these words left is not a school ("Other", "N/A"). */
const NOT_A_SCHOOL = new Set(['', 'other', 'na', 'n a', 'none', 'unknown', 'tbd', 'call', 'see remarks', 'private'])

/** "Anderson; Boyd" is "Boyd Anderson" (last name first). "Stoneman;Dougls" has no space: just a typo. */
function unreverse(name: string): string {
  const m = name.match(/^([^;]+);\s+([^;]+)$/)
  return m ? `${m[2]} ${m[1]}` : name
}

function words(name: string): string[] {
  return unreverse(name)
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ') // "Calusa (Palm Beach)" -> county tag, not part of the name
    .replace(/&/g, ' and ')
    .replace(/\b(p?k)\s*-\s*(\d)\b/g, '$1$2') // "K-8" -> "k8", "PK-8" -> "pk8"
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => SPELL_OUT[w] ?? w)
}

/**
 * The words that name the school, in order, without level words and single
 * initials ("J. P. Taravella" and "Taravella" -> "taravella"). Empty when the
 * value is not a school name.
 */
export function schoolKey(name: string): string {
  const w = words(name).filter((x) => x.length > 1 || /\d/.test(x))
  while (w.length > 1 && TRAILING_FILLER.has(w[w.length - 1]!)) w.pop()
  if (w[0] === 'the') w.shift()
  const key = w.join(' ')
  return NOT_A_SCHOOL.has(key) || TRAILING_FILLER.has(key) ? '' : key
}

/** Directions and the like: "West Boca Raton" is not "Boca Raton". */
const DISTINCT_PREFIX = new Set(['west', 'east', 'north', 'south', 'northeast', 'northwest', 'southeast', 'southwest', 'central', 'new', 'old', 'lake', 'port', 'upper', 'lower'])

/**
 * Keys that are the same school written shorter: "stoneman douglas" is
 * "marjory stoneman douglas". A key merges into the one longer key that ends
 * with it, when the extra words in front are not a direction ("west boca
 * raton" stays apart from "boca raton") and the shorter key has 2+ words.
 * Returns shorter key -> longer key.
 */
export function shortKeyMerges(keys: readonly string[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const short of keys) {
    const sw = short.split(' ')
    if (sw.length < 2) continue
    const longer = keys.filter((k) => {
      if (k === short || !k.endsWith(` ${short}`)) return false
      const extra = k.slice(0, -short.length - 1).split(' ')
      return !extra.some((x) => DISTINCT_PREFIX.has(x))
    })
    if (longer.length === 1) out.set(short, longer[0]!)
  }
  return out
}

function titleCase(s: string): string {
  return s
    .split(' ')
    .map((w) => (/^p?k-?\d+$/i.test(w) ? w.toUpperCase().replace(/^(P?K)-?(\d)/, '$1-$2') : /^[a-z]\.?$/i.test(w) ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
    .join(' ')
}

/**
 * Page name for a school from its MLS spellings (most homes first):
 * "Park Trails Elementary School", "Marjory Stoneman Douglas High School",
 * "Verde K-8 School". Prefers a spelling with capitals and no county tag.
 */
export function schoolDisplayName(spellings: ReadonlyArray<{ name: string; count: number }>, level: SchoolLevel): string {
  const mixed = (s: string) => /[A-Z]/.test(s) && /[a-z]/.test(s)
  const score = (s: string) => (mixed(s) ? 2 : 0) + (/[();]/.test(s) ? 0 : 1)
  const best = [...spellings].sort((a, b) => score(b.name) - score(a.name) || b.count - a.count || b.name.length - a.name.length)[0]
  const raw = unreverse(best?.name ?? '').replace(/\([^)]*\)/g, ' ').replace(/[;_]/g, ' ').replace(/\s+/g, ' ').trim()
  const parts = (mixed(raw) ? raw : titleCase(raw)).split(' ')
  while (parts.length > 1 && TRAILING_FILLER.has(parts[parts.length - 1]!.toLowerCase().replace(/[^a-z]/g, ''))) parts.pop()
  const base = parts.map((w) => (/^[a-z]+\.?$/i.test(w) && SPELL_OUT_TITLE[w.toLowerCase().replace('.', '')]) || w).join(' ')
  if (/\b(P?K-?\d+|Academy|Charter|Prep)\b/i.test(base)) return `${base} School`
  return `${base} ${LEVEL_WORD[level]} School`
}

const SPELL_OUT_TITLE: Record<string, string> = Object.fromEntries(
  Object.entries(SPELL_OUT).map(([k, v]) => [k, v.charAt(0).toUpperCase() + v.slice(1)]),
)

export function schoolSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Level a school's own name says it is ("... Middle School"), if any. */
export function levelFromName(name: string): SchoolLevel | null {
  const n = name.toLowerCase()
  if (/\bmiddle\b|\bjunior\b/.test(n)) return 'middle'
  if (/\bhigh\b|\bsenior\b/.test(n)) return 'high'
  if (/\belementary\b|\belem\b|\bprimary\b/.test(n)) return 'elementary'
  return null
}
