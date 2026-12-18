/**
 * Master neighborhoods from MLS names (Andy, 2026-12-18): one page per master
 * community, with every sub neighborhood folded into it.
 *
 * The MLS has no master-association field, so the master is read from the
 * names agents type. Run it on one city at a time.
 *   - "Cypress Pointe I At Heron Bay", "Mews Of Cypress Head" → the place after at / of / in
 *   - "Heron Bay - Osprey Lake", "Cypress Pointe/Heron Bay"  → the part that is itself a neighborhood
 *   - "Heron Bay North", "Parkland Royale Crown"               → a shorter neighborhood name it starts with
 *   - "Mira Lago" / "Miralago", "Falls At Parkland" / "The Falls" → the same name
 *   - "Cascata" alone, once "Cascata At Miralago" is seen        → the same master as its longer form
 * A master is always another neighborhood found in the data, never a city or
 * county name ("Mayfair At Parkland" is Mayfair).
 */
import { neighborhoodBaseName } from './neighborhoodNames.js'

export type MasterCandidate = {
  id: string
  name: string
  mlsNames: readonly string[]
  /** Active + sold homes, used to pick the bigger name as the master. */
  homes: number
}

/** A name must sit inside this many other names to become a new master page. */
const MIN_NEW_MASTER_NAMES = 3

/** Repliers cuts address.neighborhood at 25 characters. */
const MLS_NAME_MAX = 25

// After a one-word master, only these words mark a sub ("Terramar One",
// "Ternbridge Estates"); "Cypress Cay" is not part of a "Cypress".
const SUB_TAIL = new Set([
  'north', 'south', 'east', 'west', 'central', 'northeast', 'northwest', 'southeast', 'southwest',
  'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x',
  'estates', 'homes', 'villas', 'townhomes', 'townhouses', 'and', 'golf', 'country', 'club', 'cc',
])

// Names too generic to be a master by themselves ("The Landings" can't be;
// "The Landings At Wellington" is kept whole).
const GENERIC = [
  'estates', 'homes', 'villas', 'townhomes', 'townhouses', 'carriage homes', 'manor homes', 'patio homes',
  'garden homes', 'colony', 'reserve', 'reserves', 'greens', 'lakes', 'isles', 'islands', 'landings', 'village',
  'gardens', 'country club', 'golf', 'pines', 'woods', 'oaks', 'park', 'place', 'pointe', 'point', 'harbor',
  'harbour', 'shores', 'cove', 'club', 'condo', 'condominium', 'meadows', 'falls', 'palms', 'grove', 'hammocks',
  'fairways', 'courtyard', 'building', 'bldg', 'island', 'laurels', 'legends', 'ridges', 'sectors', 'villages',
  'sector', 'parcel', 'parcels', 'tract', 'pod', 'phase', 'phases', 'unit', 'section', 'replat', 'condominiums',
]

// MLS shorthand for place words ("Coral Spgs", "Palm Bch").
const SPELL_OUT: Record<string, string> = {
  spg: 'springs', spgs: 'springs', sprgs: 'springs', sprs: 'springs', bch: 'beach', ft: 'fort', lauderdal: 'lauderdale',
  pt: 'port', st: 'st', hts: 'heights', gdns: 'gardens', lks: 'lakes',
}

// Plat and company words at the end of a name ("Equestrian Club Estates Pl", "At Boca Raton Inc").
const TRAILING_NOISE = new Set(['pl', 'plat', 'inc', 'llc', 'corp', 'hoa', 'assn', 'association', 'condos', 'condo'])

function words(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
    .map((w) => SPELL_OUT[w] ?? w)
}

/** Base words: plat book codes ("180-105 B"), section numbers and a leading "the" removed. */
function baseWords(text: string): string[] {
  const noPlat = text.replace(/\b\d{2,3}\s*[- ]\s*\d{1,3}(?:\s*b)?\b/gi, ' ')
  const w = words(neighborhoodBaseName(noPlat.replace(/[-–_]/g, ' ')))
  if (w[0] === 'the' && w.length > 1) w.shift()
  while (w.length > 1 && TRAILING_NOISE.has(w[w.length - 1]!)) w.pop()
  return w
}

const squash = (w: readonly string[]) => w.join('')

/** `whole`: a part cut by / - , * (not the A of "A of B", which is rarely a place alone). */
type Part = { w: string[]; text: string; whole: boolean }

/** The parts of a name: "A - B", "A/B", "A, B", "A * B", and "A at|of|in B" (A is a piece, B a tail). */
function nameParts(raw: string): { pieces: Part[]; tails: Part[] } {
  const parts = raw
    .replace(/@/g, ' at ')
    .split(/\s*[/,*()]\s*|\s+-\s*|\s*-\s+/)
    .map((p) => p.trim())
    .filter(Boolean)
  const pieces: Part[] = []
  const tails: Part[] = []
  for (const part of parts) {
    const m = /^(.*?)\s+(?:at|of|in)\s+(.+)$/i.exec(part)
    const head = m ? m[1]! : part
    const h = baseWords(head)
    if (h.length) pieces.push({ w: h, text: head, whole: !m })
    if (m) {
      const t = baseWords(m[2]!)
      if (t.length) tails.push({ w: t, text: m[2]!, whole: false })
    }
  }
  return { pieces, tails }
}

/**
 * For each candidate in ONE city, the id of its master (masterOf); a master,
 * or a name that stands alone, is left out. A master that is not one of the
 * candidates has an id starting "new:" and its name in newMasters. `placeNames` are city and county names,
 * never a master. Cities are run apart: "Fox Ridge" in Weston and in Parkland
 * are different places, and a master that spans two cities (Heron Bay) is
 * joined in admin.
 */
export function findMasters(
  items: readonly MasterCandidate[],
  placeNames: readonly string[],
): { masterOf: Map<string, string>; newMasters: Map<string, string> } {
  const placeWords = placeNames.map((p) => words(p)).filter((w) => w.length)
  // A place and each leading part of it: "Coral" of Coral Springs is never a master.
  const places = new Set(placeWords.flatMap((w) => w.map((_, i) => squash(w.slice(0, i + 1)))))
  const placePrefix = (k: string) => placeWords.some((w) => squash(w).startsWith(k))
  const generic = new Set(GENERIC.map((g) => squash(words(g))))

  /** "landings at wellington" → keys "landingsatwellington" (always) and "landings" (when not generic). */
  const keysOf = (w: string[]): string[] => {
    const full = squash(w)
    if (!full || places.has(full)) return []
    for (const pw of placeWords) {
      for (const joiner of [['at'], ['of'], ['in'], []]) {
        const suffix = [...joiner, ...pw]
        if (w.length > suffix.length && suffix.every((x, i) => w[w.length - suffix.length + i] === x)) {
          const head = w.slice(0, w.length - suffix.length)
          const stripped = squash(head)
          const keys = [squash([...head, 'at', ...pw])]
          if (stripped.length >= 4 && !generic.has(stripped) && !places.has(stripped)) keys.push(stripped)
          return keys
        }
      }
    }
    return full.length >= 4 && !generic.has(full) ? [full] : []
  }

  // Union-find: names that share a key are one place.
  const parent = new Map<string, string>(items.map((i) => [i.id, i.id]))
  const find = (id: string): string => {
    let r = id
    while (parent.get(r) !== r) r = parent.get(r)!
    parent.set(id, r)
    return r
  }
  const index = new Map<string, string[]>()
  for (const item of items) {
    for (const k of keysOf(baseWords(item.name))) {
      const list = index.get(k) ?? []
      for (const other of list) parent.set(find(other), find(item.id))
      index.set(k, [...list, item.id])
    }
  }
  const groups = new Map<string, MasterCandidate[]>()
  for (const item of items) groups.set(find(item.id), [...(groups.get(find(item.id)) ?? []), item])
  const groupHomes = new Map([...groups].map(([g, list]) => [g, list.reduce((s, i) => s + i.homes, 0)]))
  const groupOf = (k: string) => {
    const ids = index.get(k)
    return ids?.length ? find(ids[0]!) : null
  }
  /** Lookup keys of a part: its own keys, then without a leading city ("Wellington Polo West Estates"). */
  const lookupKeys = (w: string[]): string[] => {
    const keys = keysOf(w)
    for (const pw of placeWords) {
      if (w.length > pw.length && pw.every((x, i) => w[i] === x)) keys.push(...keysOf(w.slice(pw.length)))
    }
    return keys
  }

  type Hit = { group: string; homes: number }
  const better = (a: Hit | null, g: string | null, self: string): Hit | null => {
    if (!g || g === self) return a
    const homes = groupHomes.get(g) ?? 0
    return !a || homes > a.homes ? { group: g, homes } : a
  }

  // Names that appear only inside other names ("Catalina / Polo Club",
  // "Lakefield Of The Landings At Wellington"): key → groups that name it.
  const mentions = new Map<string, { texts: Map<string, number>; groups: Set<string>; truncated: boolean }>()
  const mention = (k: string, text: string, group: string, truncated: boolean) => {
    const m = mentions.get(k) ?? { texts: new Map<string, number>(), groups: new Set<string>(), truncated }
    m.groups.add(group)
    if (!truncated) {
      // The most used full spelling names the page ("The Landings At Wellington").
      const t = titleCase(neighborhoodBaseName(text.trim()))
      m.texts.set(t, (m.texts.get(t) ?? 0) + 1)
      m.truncated = false
    }
    mentions.set(k, m)
  }

  // Each group's master group.
  const masterOf = new Map<string, string>()
  // Groups placed only by a part or shorter name, not by "at"; a new master can still take them.
  const weak = new Set<string>()
  const votes = new Map<string, Set<string>>()
  for (const [self, members] of groups) {
    let tailHit: Hit | null = null
    let pieceHit: Hit | null = null
    for (const item of members) {
      for (const raw of [item.name, ...item.mlsNames]) {
        const { pieces, tails } = nameParts(raw)
        const parts = pieces.filter((p) => p.whole)
        const len = raw.trim().length
        const truncated = len >= MLS_NAME_MAX - 1 && len <= MLS_NAME_MAX + 1
        for (const p of pieces) {
          for (const k of lookupKeys(p.w)) {
            const g = groupOf(k)
            pieceHit = better(pieceHit, g, self)
            if (!g && p.whole && parts.length > 1) mention(k, p.text, self, false)
          }
        }
        // "Kings Isle (Isle Of Tuscany)": a known whole part beats an unknown tail.
        const knownPart = parts.some((p) => lookupKeys(p.w).some((k) => groupOf(k) && groupOf(k) !== self))
        let nameTail: Hit | null = null
        for (const t of tails) {
          const keys = lookupKeys(t.w)
          for (const k of keys) nameTail = better(nameTail, groupOf(k), self)
          const tk = squash(t.w)
          if (!nameTail && truncated && tk.length >= 4 && !placePrefix(tk)) {
            for (const [k, ids] of index) {
              if (k.startsWith(tk) || (k.length >= 6 && tk.startsWith(k))) nameTail = better(nameTail, find(ids[0]!), self)
            }
          }
          if (!nameTail && !knownPart && keys[0] && !(truncated && placePrefix(tk))) mention(keys[0], t.text, self, truncated)
        }
        if (!nameTail) continue
        tailHit = better(tailHit, nameTail.group, self)
        // Every other part of "Triple H Ranch, Cascata At Miralago" votes for Miralago.
        for (const p of pieces) {
          for (const k of keysOf(p.w)) {
            const g = groupOf(k)
            if (g && g !== nameTail.group) votes.set(g, new Set([...(votes.get(g) ?? []), nameTail.group]))
          }
        }
      }
    }
    const hit = tailHit ?? pieceHit
    if (hit) {
      masterOf.set(self, hit.group)
      if (!tailHit) weak.add(self).add(hit.group)
      continue
    }
    // A shorter neighborhood name this one starts with. After a one-word
    // name only section words count ("Terramar One", not "Cypress Cay").
    const w = baseWords(members[0]!.name)
    for (let n = w.length - 1; n >= 1; n--) {
      const tailOnly = w.slice(n).every((x) => SUB_TAIL.has(x))
      if (n === 1 && !tailOnly) continue
      const g = groupOf(squash(w.slice(0, n)))
      if (!g || g === self) continue
      // A tiny short name ("Parkland Golf", 5 homes) and a big long one
      // ("Parkland Golf & Country Club", 78) are one place: the big one leads.
      const mine = groupHomes.get(self) ?? 0
      if (tailOnly || (groupHomes.get(g) ?? 0) >= mine * 0.2) masterOf.set(self, g)
      else if (!masterOf.has(g)) masterOf.set(g, self)
      weak.add(self)
      weak.add(g)
      break
    }
  }
  // "Cascata" alone follows "Cascata At Miralago" when that part has one master.
  for (const [g, masters] of votes) {
    const m = [...masters][0]!
    if (masters.size === 1 && !masterOf.has(g) && m !== g) masterOf.set(g, m)
  }

  // A name inside 3+ other names that is not a neighborhood of its own
  // becomes a new master ("Polo Club", "The Landings At Wellington"). A name
  // cut at 25 characters joins the full one it starts.
  for (const [k, m] of mentions) {
    if (!m.truncated) continue
    const full = [...mentions.keys()].find((o) => o !== k && o.startsWith(k) && !mentions.get(o)!.truncated)
    if (!full) continue
    m.groups.forEach((g) => mentions.get(full)!.groups.add(g))
    mentions.delete(k)
  }
  const newMasters = new Map<string, string>()
  for (const [k, m] of [...mentions].sort((a, b) => b[1].groups.size - a[1].groups.size)) {
    // "Binks Forest Of The Landings At Wellington" sits under Binks Forest by
    // its name: Binks Forest itself then goes under The Landings.
    const free = new Set<string>()
    for (const g of m.groups) {
      const up = weak.has(g) ? (masterOf.get(g) ?? g) : g
      if (!masterOf.has(up) || weak.has(up)) free.add(masterOf.has(up) && weak.has(up) ? masterOf.get(up)! : up)
    }
    for (const g of [...free]) if (masterOf.has(g) && !weak.has(g)) free.delete(g)
    if (m.groups.size < MIN_NEW_MASTER_NAMES || free.size < 2 || !m.texts.size) continue
    const id = `new:${k}`
    newMasters.set(id, [...m.texts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]![0])
    groups.set(id, [])
    for (const g of free) masterOf.set(g, id)
  }

  // Follow chains to the top (Heron Bay North Plat 3 → Heron Bay North → Heron Bay); stop at a loop.
  const top = (g: string): string => {
    const seen = new Set([g])
    let cur = g
    while (masterOf.has(cur)) {
      const next = masterOf.get(cur)!
      if (seen.has(next)) break
      seen.add(next)
      cur = next
    }
    return cur
  }
  // The page that leads: the biggest name in the top group.
  const lead = (g: string) =>
    newMasters.has(g) ? g : [...groups.get(g)!].sort((a, b) => b.homes - a.homes || a.name.length - b.name.length)[0]!.id

  const out = new Map<string, string>()
  for (const item of items) {
    const master = lead(top(find(item.id)))
    if (master !== item.id) out.set(item.id, master)
  }
  return { masterOf: out, newMasters }
}

function titleCase(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .replace(/(^|[\s/-])([a-z])/g, (_, sep: string, c: string) => sep + c.toUpperCase())
    .replace(/\b(At|Of|In|And|The)\b/g, (w, _x, i: number) => (i === 0 ? w : w.toLowerCase()))
}
