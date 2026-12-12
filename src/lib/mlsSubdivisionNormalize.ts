/**
 * MLS `address.neighborhood` is a free-text agent field (legal subdivision /
 * community). Boards dump near-duplicates: "1 South Side Park" vs
 * "South Side Park" vs "1 Southside Park", double spaces, punctuation noise.
 *
 * We never invent names — we only group exact MLS strings that soft-match so
 * the picker shows one clean label, then expand back to every raw variant
 * when searching (Repliers needs exact neighborhood match).
 */

const JUNK_NAMES = new Set([
  '',
  '.',
  '-',
  '--',
  'n/a',
  'na',
  'none',
  'null',
  'unknown',
])

/** City names agents dump as neighborhood — not buyer communities. */
const CITY_ONLY_SUBDIVISIONS = new Set(['boca raton', 'palm beach'])

/**
 * Palm Beach / county appraisal “zone” dumps — not buyer communities.
 * e.g. "Palm Beach 4750; 4760; 4770; 4780; 4860; 4870; 488"
 *      "Palm Bch 4180;4190;4240;4250;4260;4270;4280;4290"
 */
export function isMlsZoneCodeSubdivision(name: string): boolean {
  const trimmed = name.trim()
  if (!trimmed) return false
  const semis = (trimmed.match(/;/g) || []).length
  if (semis >= 1 && /\d{3,}\s*;\s*\d{3,}/.test(trimmed)) {
    if (/^palm\s*b(?:ea)?ch\b/i.test(trimmed)) return true
    if (/^(pb|pbc)\b/i.test(trimmed)) return true
    // Generic: mostly digit lists with 2+ semicolons
    if (semis >= 2) return true
  }
  return false
}

/** Official-records / condo-declaration dumps — keep in raw for search, never as chip. */
export function looksLikeLegalRecordSubdivision(name: string): boolean {
  const t = name.trim()
  if (!t) return false
  if (/\bfiled\s+in\b/i.test(t)) return true
  if (/\bcond(?:ominium)?\s+decl\b/i.test(t)) return true
  if (/\bin\s+or\s*\d/i.test(t)) return true
  if (/\bor\d{3,}/i.test(t)) return true
  if (/\bone\s+thru\s+\d/i.test(t)) return true
  return false
}

export function isJunkSubdivisionName(name: string): boolean {
  const trimmed = name.trim()
  if (!trimmed) return true
  if (JUNK_NAMES.has(trimmed.toLowerCase())) return true
  // Pure numeric MLS noise ("0", "0.00")
  if (/^\d+(\.\d+)?$/.test(trimmed)) return true
  if (CITY_ONLY_SUBDIVISIONS.has(trimmed.toLowerCase())) return true
  // MLS garbage prefixes (¤, bullets, etc.)
  if (/^[^\p{L}\p{N}#]/u.test(trimmed)) return true
  if (isMlsZoneCodeSubdivision(trimmed)) return true
  return false
}

/**
 * Soft key with trailing Sec/Ph/Unit + number (and bare trailing plat numbers)
 * stripped — used only to fold section/phase variants under one parent.
 * Leading 3+ digit building IDs are preserved.
 */
export function subdivisionParentSoftKey(name: string): string {
  let key = subdivisionSoftKey(name)
  if (!key) return ''
  // "Sector 4 North" / "Sector 5 Parcel 23" → keep sector number as identity
  // ("sector 4"), but do not collapse every Sector N into bare "sector".
  const sectorLead = key.match(/^(sector(?:\s+\d+)+)\b/)
  if (sectorLead) return sectorLead[1]
  // "sandalfoot cove sec 11" / "boca azul ph 4 and 5" / "unit 3"
  key = key.replace(
    /\b(?:sec(?:tion)?|ph(?:ase)?|unit|bldg|building|apt|tr|tract|sub(?:division)?)\s+(?:no\.?\s*)?\d+[a-z]?(?:\s+\d+[a-z]?)*\s*$/i,
    ''
  )
  // "boca gardens 3" / "boca gardens 4" — trailing plat numbers only when a
  // real multi-word community remains. Bare "sector 4" must stay distinct.
  const withoutTrailingNums = key.replace(
    /\s+\d+[a-z]?(?:\s+\d+[a-z]?)*\s*$/i,
    ''
  )
  if (
    withoutTrailingNums &&
    withoutTrailingNums !== key &&
    withoutTrailingNums.split(' ').filter(Boolean).length >= 2
  ) {
    key = withoutTrailingNums
  }
  // "Tower 155" / "Tower 155 Condo" / "Boca Bayou Condo" → same parent
  key = key.replace(/\s+condos?\s*$/i, '')
  return key.replace(/\s+/g, ' ').trim()
}

/** Strip Sec/Ph/Unit/Plat/Sub suffixes for a buyer-facing parent community label. */
function stripSectionSuffixForLabel(name: string): string {
  let s = name.trim()
  s = s.replace(
    /\s+\b(?:Sec(?:tion)?|Ph(?:ase)?|Unit|Bldg|Building|Apt|Tr(?:act)?|Plat|Pl|Sub(?:division)?)\s+(?:No\.?\s*)?(?:\d+[a-z]?|[IVXLC]{1,5}|One|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten)(?:\s+(?:\d+[a-z]?|&|And))*\s*$/i,
    ''
  )
  s = s.replace(/\s+\d+[a-z]?(?:\s+\d+[a-z]?)*\s*$/i, '')
  return s.replace(/\s+/g, ' ').trim() || name.trim()
}

/**
 * Buyer-facing chip label. When Sec/Ph/Unit variants are folded under one
 * parent, name the whole community — never one section's spelling
 * ("Pheasant Walk", not "Pheasant Walk Sec 2").
 */
export function preferCommunityLabel(variants: readonly string[]): string {
  const full = preferFullSubdivisionName(variants)
  if (!full || variants.length < 2) return full

  const parentKeys = new Set(
    variants.map((v) => subdivisionParentSoftKey(v) || subdivisionSoftKey(v))
  )
  if (parentKeys.size !== 1) return full
  const parentKey = [...parentKeys][0]
  if (!parentKey) return full

  const softKeys = new Set(variants.map((v) => subdivisionSoftKey(v)))
  // Only spelling/truncation variants — longest complete name is fine.
  if (softKeys.size <= 1) return full

  const bare = variants.filter(
    (v) =>
      !looksTruncatedSubdivision(v) && subdivisionSoftKey(v) === parentKey
  )
  if (bare.length) return preferFullSubdivisionName(bare)

  const stripped = stripSectionSuffixForLabel(full)
  if (
    stripped &&
    stripped !== full &&
    subdivisionSoftKey(stripped) === parentKey
  ) {
    return stripped
  }
  return full
}

/**
 * Soft key for grouping near-duplicates.
 * Strips only 1–2 digit plat prefixes ("1 South Side Park" → south side park),
 * NOT 3+ digit building numbers ("1060 Brickell Condo" stays distinct).
 * Treats "&" and "AND" as the same token so MLS spellings collapse together.
 */
export function subdivisionSoftKey(name: string): string {
  let s = name.trim().toLowerCase()
  s = s.replace(/^\d{1,2}\s+(?=[\p{L}])/u, '')
  s = s.replace(/southside/g, 'south side')
  s = s.replace(/[.@_/\\|&]+/g, ' ')
  s = s.replace(/\band\b/g, ' ')
  s = s.replace(/\b(st|mr|dr|mt)\./g, '$1')
  s = s.replace(/[^a-z0-9\s]/g, ' ')
  s = s.replace(/\s+/g, ' ').trim()
  return s
}

/**
 * True when `short` is the same community as `long` with a truncated ending
 * ("parkland golf country c" → "parkland golf country club", or missing
 * trailing whole words like "… country" → "… country club").
 */
function isSoftKeyTruncation(short: string, long: string): boolean {
  if (!short || !long || short === long) return false
  const shortTokens = short.split(' ')
  const longTokens = long.split(' ')
  if (shortTokens.length > longTokens.length) return false
  for (let i = 0; i < shortTokens.length; i++) {
    const s = shortTokens[i]
    const l = longTokens[i]
    if (s === l) continue
    // Mid-word cut only on the final short token ("c" / "club").
    if (
      i === shortTokens.length - 1 &&
      l.startsWith(s) &&
      s.length < l.length
    ) {
      return true
    }
    return false
  }
  return shortTokens.length < longTokens.length
}

/**
 * Complete community endings. A long MLS string that already ends in one of
 * these is treated as whole; otherwise length ≥ 24 often means a cut field.
 */
const COMPLETE_COMMUNITY_SUFFIX =
  /\b(club|estates?|acres|village|hills?|point|bay|isles?|keys?|manor|heights|gardens?|woods?|lakes?|ranch(?:es)?|cove|cay|run|place|park)\b/i

/** Same subdivision under &/AND, case, or MLS truncation differences. */
export function isSubdivisionSpellingOf(seed: string, candidate: string): boolean {
  const a = subdivisionSoftKey(seed)
  const b = subdivisionSoftKey(candidate)
  if (!a || !b) return false
  if (a === b) return true

  const seedIsShort = a.length <= b.length
  const short = seedIsShort ? a : b
  const long = seedIsShort ? b : a
  if (!isSoftKeyTruncation(short, long)) return false

  const shortTokens = short.split(' ')
  const longTokens = long.split(' ')
  const last = shortTokens.length - 1
  const midWord =
    Boolean(longTokens[last]) &&
    shortTokens[last] !== longTokens[last] &&
    longTokens[last].startsWith(shortTokens[last]) &&
    shortTokens[last].length < longTokens[last].length

  // "Country C" → "Country Club" is always safe. Extra trailing words
  // ("… Country" → "… Country Club") only when the shorter form looks cut off,
  // so a complete "Heron Bay" does not absorb "Heron Bay Country Club".
  if (midWord) return true
  return looksTruncatedSubdivision(seedIsShort ? seed : candidate)
}

/** MLS field cut off mid-word ("Country C") — never show this as the chip. */
export function looksTruncatedSubdivision(name: string): boolean {
  const trimmed = name.trim()
  const tokens = subdivisionSoftKey(trimmed).split(' ').filter(Boolean)
  if (!tokens.length) return true
  if (tokens[tokens.length - 1].length <= 2) return true
  // Free-text MLS neighborhood fields are often capped around 24–30 chars.
  if (trimmed.length >= 24 && !COMPLETE_COMMUNITY_SUFFIX.test(trimmed)) return true
  return false
}

/** Prefer the longest complete MLS spelling for buyer-facing labels. */
export function preferFullSubdivisionName(variants: readonly string[]): string {
  const unprefixed = variants.filter((v) => !/^\d{1,2}\s+/u.test(v.trim()))
  const pool = unprefixed.length ? unprefixed : [...variants]
  const score = (name: string): number => {
    const keyLen = subdivisionSoftKey(name).length
    const ampBonus = name.includes('&') ? 1 : 0
    const truncPenalty = looksTruncatedSubdivision(name) ? 10_000 : 0
    const legalPenalty = looksLikeLegalRecordSubdivision(name) ? 50_000 : 0
    return keyLen * 10 + ampBonus - truncPenalty - legalPenalty
  }
  return [...pool].sort(
    (a, b) =>
      score(b) - score(a) || a.localeCompare(b, undefined, { sensitivity: 'base' })
  )[0]
}

/** Exact & ↔ AND spellings Repliers may store as separate neighborhood strings. */
export function andAmpVariants(name: string): string[] {
  const trimmed = name.trim()
  if (!trimmed) return []
  const out = new Set<string>([trimmed])
  const asAmp = trimmed.replace(/\s*\bAND\b\s*/gi, ' & ').replace(/\s+/g, ' ').trim()
  const asAnd = trimmed.replace(/\s*&\s*/g, ' AND ').replace(/\s+/g, ' ').trim()
  if (asAmp) out.add(asAmp)
  if (asAnd) out.add(asAnd)
  return [...out]
}

/**
 * Every MLS spelling of `seed` found in `catalog`, plus &/AND variants.
 * Used when there is no LiveBy polygon and Repliers needs exact neighborhood match.
 */
export function matchSubdivisionSpellings(
  seed: string,
  catalog: readonly string[]
): string[] {
  if (isJunkSubdivisionName(seed)) return []
  const matched = catalog.filter(
    (name) => !isJunkSubdivisionName(name) && isSubdivisionSpellingOf(seed, name)
  )
  const pool = new Set<string>()
  for (const name of [seed, ...matched]) {
    for (const variant of andAmpVariants(name)) pool.add(variant)
  }
  return [...pool]
}

/**
 * Resolve a buyer-facing label + every search spelling for an MLS subdivision.
 * Returns null when the only forms still look truncated — callers should use ZIP.
 */
export function resolveSubdivisionForCompare(
  seed: string,
  catalog: readonly string[]
): { displayName: string; neighborhoods: string[] } | null {
  const spellings = matchSubdivisionSpellings(seed, catalog)
  if (!spellings.length) return null

  const displayPool = [
    seed,
    ...catalog.filter(
      (name) => !isJunkSubdivisionName(name) && isSubdivisionSpellingOf(seed, name)
    ),
  ]
  const full = preferFullSubdivisionName(displayPool)
  if (!full || looksTruncatedSubdivision(full)) return null
  // Seed was cut off and catalog never offered a longer form.
  if (
    looksTruncatedSubdivision(seed) &&
    subdivisionSoftKey(full).length <= subdivisionSoftKey(seed).length
  ) {
    return null
  }

  return {
    displayName: full,
    neighborhoods: spellings,
  }
}

export function preferredDisplayName(variants: readonly string[]): string {
  // Prefer an unprefixed form when present ("South Side Park" over "1 …").
  const unprefixed = variants.filter((v) => !/^\d{1,2}\s+/u.test(v.trim()))
  const pool = unprefixed.length ? unprefixed : variants
  return [...pool].sort(
    (a, b) => a.length - b.length || a.localeCompare(b, undefined, { sensitivity: 'base' })
  )[0]
}

export type SubdivisionGroup = {
  /** Clean label shown in the picker. */
  label: string
  /** Exact MLS strings that must all be sent on search. */
  raw: string[]
}

/** Offline curated map (see `data/mls-communities-curated.json`). */
export type CuratedSubdivisionMap = {
  version: number
  curatedAt?: string
  source?: string
  /** Exact MLS strings hidden from the picker (zone codes, junk). */
  hidden?: string[]
  groups: Array<{
    label: string
    raw: string[]
    /** rule = deterministic script; llm = model draft; reviewed = human OK */
    confidence?: 'rule' | 'llm' | 'reviewed'
  }>
}

/**
 * Group live aggregate names into picker chips.
 *
 * 1. Drop junk / zone codes
 * 2. Soft-key buckets (plat prefix, &/AND)
 * 3. Fold Sec/Ph/Unit + truncation siblings into one group
 * 4. Label = longest complete MLS spelling (never invent names)
 */
export function groupSubdivisionNames(
  names: readonly string[]
): SubdivisionGroup[] {
  const cleaned = [
    ...new Set(
      names
        .map((n) => n.trim())
        .filter((n) => n && !isJunkSubdivisionName(n))
    ),
  ]
  if (!cleaned.length) return []

  // Union-find over parent soft keys + truncation links.
  const parent = new Map<string, string>()
  const find = (id: string): string => {
    let cur = id
    while (parent.get(cur) !== cur) {
      const p = parent.get(cur)!
      parent.set(cur, parent.get(p) ?? p)
      cur = parent.get(cur)!
    }
    return cur
  }
  const union = (a: string, b: string) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent.set(ra, rb)
  }

  const ids = cleaned.map((_, i) => String(i))
  for (const id of ids) parent.set(id, id)

  const byParentKey = new Map<string, string[]>()
  for (let i = 0; i < cleaned.length; i++) {
    const pk =
      subdivisionParentSoftKey(cleaned[i]) || subdivisionSoftKey(cleaned[i])
    if (!pk) continue
    const list = byParentKey.get(pk) ?? []
    list.push(ids[i])
    byParentKey.set(pk, list)
  }
  for (const list of byParentKey.values()) {
    for (let i = 1; i < list.length; i++) union(list[0], list[i])
  }

  // Truncation: only compare names that share the same first two soft tokens
  // (full O(n²) is too expensive on board-wide catalogs).
  const byPrefix = new Map<string, number[]>()
  for (let i = 0; i < cleaned.length; i++) {
    const tokens = subdivisionSoftKey(cleaned[i]).split(' ').filter(Boolean)
    const prefix = tokens.slice(0, 2).join(' ') || tokens[0] || ''
    if (!prefix) continue
    const list = byPrefix.get(prefix) ?? []
    list.push(i)
    byPrefix.set(prefix, list)
  }
  for (const list of byPrefix.values()) {
    for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length; b++) {
        const i = list[a]
        const j = list[b]
        if (find(ids[i]) === find(ids[j])) continue
        if (isSubdivisionSpellingOf(cleaned[i], cleaned[j])) {
          union(ids[i], ids[j])
        }
      }
    }
  }

  const buckets = new Map<string, string[]>()
  for (let i = 0; i < cleaned.length; i++) {
    const root = find(ids[i])
    const list = buckets.get(root) ?? []
    list.push(cleaned[i])
    buckets.set(root, list)
  }

  return [...buckets.values()]
    .map((raw) => ({
      label: preferCommunityLabel(raw),
      raw: [...raw].sort((a, b) => a.localeCompare(b)),
    }))
    .sort((a, b) => a.label.localeCompare(b.label))
}

type CuratedGroup = CuratedSubdivisionMap['groups'][number]

/** Shared leading soft-key tokens — used to pick the best curated fold target. */
function softKeyPrefixScore(name: string, sample: string): number {
  const a = subdivisionSoftKey(name).split(' ').filter(Boolean)
  const b = subdivisionSoftKey(sample).split(' ').filter(Boolean)
  let i = 0
  while (i < a.length && i < b.length && a[i] === b[i]) i++
  return i
}

/**
 * Pick a curated group for a live spelling that is not an exact raw hit.
 * Prefers unique parent-key matches; otherwise the clearest spelling / prefix winner.
 */
function pickCuratedFoldTarget(
  name: string,
  candidates: readonly CuratedGroup[]
): CuratedGroup | null {
  if (!candidates.length) return null
  if (candidates.length === 1) return candidates[0]

  let bestScore = -1
  let best: CuratedGroup | null = null
  let tied = false
  for (const g of candidates) {
    let score = 0
    for (const r of [g.label, ...g.raw]) {
      const trimmed = r.trim()
      if (!trimmed) continue
      if (isSubdivisionSpellingOf(name, trimmed)) {
        score = Math.max(score, 1000 + softKeyPrefixScore(name, trimmed) * 10)
      } else {
        score = Math.max(score, softKeyPrefixScore(name, trimmed))
      }
    }
    if (score > bestScore) {
      bestScore = score
      best = g
      tied = false
    } else if (score === bestScore && g !== best) {
      tied = true
    }
  }
  // Need a clear winner with at least two shared leading tokens (or a spelling hit).
  if (tied || !best || bestScore < 2) return null
  return best
}

function findCuratedFoldTarget(
  name: string,
  parentToGroups: Map<string, CuratedGroup[]>,
  prefixToSamples: Map<string, Array<{ group: CuratedGroup; sample: string }>>
): CuratedGroup | null {
  const pk = subdivisionParentSoftKey(name) || subdivisionSoftKey(name)
  if (pk) {
    const parentHits = parentToGroups.get(pk)
    if (parentHits?.length) {
      const picked = pickCuratedFoldTarget(name, parentHits)
      if (picked) return picked
    }
  }

  const tokens = subdivisionSoftKey(name).split(' ').filter(Boolean)
  const prefix = tokens.slice(0, 2).join(' ') || tokens[0] || ''
  if (!prefix) return null
  const samples = prefixToSamples.get(prefix) ?? []
  const spellingHits: CuratedGroup[] = []
  const seen = new Set<CuratedGroup>()
  for (const { group, sample } of samples) {
    if (seen.has(group)) continue
    if (!isSubdivisionSpellingOf(name, sample)) continue
    seen.add(group)
    spellingHits.push(group)
  }
  return pickCuratedFoldTarget(name, spellingHits)
}

/**
 * Overlay an offline curated map onto live aggregate names.
 * Curated `raw` variants not in the live list are still kept for search expand.
 * New live spellings that soft-match a curated group (parent Sec/Ph/Condo key or
 * truncation) fold into that group; only true unknowns fall through to rules.
 */
export function applyCuratedSubdivisionMap(
  liveNames: readonly string[],
  curated: CuratedSubdivisionMap | null | undefined
): SubdivisionGroup[] {
  if (!curated?.groups?.length) return groupSubdivisionNames(liveNames)

  const hidden = new Set(
    (curated.hidden ?? []).map((h) => h.trim()).filter(Boolean)
  )
  const live = [
    ...new Set(
      liveNames
        .map((n) => n.trim())
        .filter((n) => n && !hidden.has(n) && !isJunkSubdivisionName(n))
    ),
  ]

  const rawToGroup = new Map<string, CuratedGroup>()
  const parentToGroups = new Map<string, CuratedGroup[]>()
  const prefixToSamples = new Map<
    string,
    Array<{ group: CuratedGroup; sample: string }>
  >()

  for (const g of curated.groups) {
    const samples = new Set(
      [...g.raw, g.label].map((r) => r.trim()).filter(Boolean)
    )
    for (const sample of samples) {
      rawToGroup.set(sample, g)
      const pk =
        subdivisionParentSoftKey(sample) || subdivisionSoftKey(sample)
      if (pk) {
        const list = parentToGroups.get(pk) ?? []
        if (!list.includes(g)) list.push(g)
        parentToGroups.set(pk, list)
      }
      const tokens = subdivisionSoftKey(sample).split(' ').filter(Boolean)
      const prefix = tokens.slice(0, 2).join(' ') || tokens[0] || ''
      if (!prefix) continue
      const list = prefixToSamples.get(prefix) ?? []
      list.push({ group: g, sample })
      prefixToSamples.set(prefix, list)
    }
  }

  const usedCurated = new Map<CuratedGroup, Set<string>>()
  const unmatched: string[] = []
  for (const name of live) {
    const exact = rawToGroup.get(name)
    if (exact) {
      if (!usedCurated.has(exact)) usedCurated.set(exact, new Set())
      continue
    }
    const folded = findCuratedFoldTarget(name, parentToGroups, prefixToSamples)
    if (folded) {
      const extras = usedCurated.get(folded) ?? new Set<string>()
      extras.add(name)
      usedCurated.set(folded, extras)
      continue
    }
    unmatched.push(name)
  }

  const fromCurated: SubdivisionGroup[] = [...usedCurated.entries()].map(
    ([g, extras]) => ({
      label: g.label,
      // Keep every curated spelling plus newly seen live variants for search.
      raw: [
        ...new Set(
          [...g.raw, ...extras].map((r) => r.trim()).filter(Boolean)
        ),
      ].sort((a, b) => a.localeCompare(b)),
    })
  )

  const fromRules = groupSubdivisionNames(unmatched)
  const byLabel = new Map<string, SubdivisionGroup>()
  for (const g of [...fromCurated, ...fromRules]) {
    const prev = byLabel.get(g.label)
    if (!prev) {
      byLabel.set(g.label, g)
      continue
    }
    byLabel.set(g.label, {
      label: g.label,
      raw: [...new Set([...prev.raw, ...g.raw])].sort((a, b) =>
        a.localeCompare(b)
      ),
    })
  }
  return [...byLabel.values()].sort((a, b) => a.label.localeCompare(b.label))
}

/** Expand clean labels (or prior raw values) to every exact MLS string. */
export function expandSubdivisionSelection(
  selected: readonly string[],
  groups: readonly SubdivisionGroup[]
): string[] {
  const byLabel = new Map(groups.map((g) => [g.label, g.raw]))
  const byRaw = new Map<string, string[]>()
  for (const g of groups) {
    for (const r of g.raw) byRaw.set(r, g.raw)
  }
  const out = new Set<string>()
  for (const s of selected) {
    const trimmed = s.trim()
    if (!trimmed) continue
    const fromLabel = byLabel.get(trimmed)
    if (fromLabel) {
      fromLabel.forEach((r) => out.add(r))
      continue
    }
    const fromRaw = byRaw.get(trimmed)
    if (fromRaw) {
      fromRaw.forEach((r) => out.add(r))
      continue
    }
    out.add(trimmed) // freeSolo / unknown
  }
  return [...out]
}

/** Collapse stored raw MLS values into one chip label per group. */
export function collapseSubdivisionValues(
  selected: readonly string[],
  groups: readonly SubdivisionGroup[]
): string[] {
  const byRaw = new Map<string, string>()
  for (const g of groups) {
    for (const r of g.raw) byRaw.set(r, g.label)
  }
  const labels: string[] = []
  const seen = new Set<string>()
  for (const s of selected) {
    const label = byRaw.get(s) ?? s
    if (seen.has(label)) continue
    seen.add(label)
    labels.push(label)
  }
  return labels
}
