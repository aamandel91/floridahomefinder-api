/**
 * Suggested neighborhood names for the neighborhood pages review screen.
 *
 * MLS neighborhood names split one place into many spellings: "Boca Raton
 * Square Unit 8" / "Unit 19", "Boca Teeca Condo 2" / "Condo 9", names cut at
 * 25 characters ("Fanshaw At Century Villag"), "Con" / "Pu" stubs of
 * "Condo" / "PUD". groupSubdivisionNames does the first pass; this adds a
 * second pass on a looser key and a cleaner label. A person still reviews
 * every suggestion before a page goes live.
 */
import { groupSubdivisionNames, isJunkSubdivisionName } from './mlsSubdivisionNormalize.js'

/** Repliers cuts address.neighborhood at this length. */
const MLS_NAME_MAX = 25

// Trailing words that only number or classify a section of a neighborhood.
const TRAILING = new RegExp(
  '\\s+(?:' +
    [
      // The number needs a space or must be digits: "Tr 2", "Sec3", never the
      // "ace" of "Eagle Trace" or the "c" of "Town Parc".
      '(?:unit|un|sec|sect|section|ph|phase|pod|parcel|par|plat|replat|tract|tr|blk|block|bldg|building|no|add|addition|amd|amended|rev|revised|pt|part)(?:[\\s.-]+[a-z0-9]{1,4}|\\d{1,4}[a-z]?)?',
      'condo(?:minium)?s?|cond|con|co|pud|pu|sub|subdivision|subd|apts?|in|of|and|at|the',
      '\\d+[a-z]?',
      '[ivx]{1,5}',
      '[a-z]',
    ].join('|') +
    ')$',
  'i',
)

/** Lowercase key with section numbers and condo / PUD words removed from the end. */
export function neighborhoodBaseName(name: string): string {
  let base = name.replace(/[-–]/g, ' ').replace(/\s+/g, ' ').trim()
  for (let i = 0; i < 8; i++) {
    const next = base.replace(TRAILING, '').trim()
    if (next === base || next.length < 3) break
    base = next
  }
  return base
}

function key(name: string): string {
  return neighborhoodBaseName(name).toLowerCase()
}

/** County plat codes and placeholders, never a neighborhood ("Palm Bch 4180;4190"). */
export function isNonNeighborhoodName(name: string): boolean {
  const n = name.trim()
  if (!n || n.includes(';')) return true
  if (/^palm (?:bch|beach) [\d,; ]+/i.test(n)) return true
  if (/^[\d\s-]+$/.test(n)) return true
  return isJunkSubdivisionName(n)
}

export type NeighborhoodSuggestion = { label: string; raw: string[] }

/**
 * Group raw MLS names into suggested neighborhoods. `counts` (active
 * listings per raw name) picks the label: the cleaned name of the most
 * common untruncated spelling.
 */
export function suggestNeighborhoodGroups(
  names: readonly string[],
  counts: Readonly<Record<string, number>> = {},
): NeighborhoodSuggestion[] {
  const clean = [...new Set(names.map((n) => n.trim()))].filter((n) => !isNonNeighborhoodName(n))
  const first = groupSubdivisionNames(clean)

  // Second pass: merge groups that share the looser key, or whose key is a
  // prefix of another's when the shorter one was cut at 25 characters.
  const merged = new Map<string, Set<string>>()
  const keyOf = (raws: string[]) => key(raws[0]!)
  for (const group of first) {
    const raws = group.raw.length ? group.raw : [group.label]
    let k = keyOf(raws)
    for (const raw of raws) {
      const rk = key(raw)
      if (rk.length < k.length) k = rk
    }
    const set = merged.get(k) ?? new Set<string>()
    raws.forEach((r) => set.add(r))
    merged.set(k, set)
  }
  const keys = [...merged.keys()].sort((a, b) => b.length - a.length)
  for (const short of [...keys].reverse()) {
    const raws = merged.get(short)
    if (!raws) continue
    const truncated = [...raws].some((r) => r.length === MLS_NAME_MAX)
    if (!truncated) continue
    const longer = keys.find((k) => k !== short && k.length > short.length && k.startsWith(short) && merged.has(k))
    if (!longer) continue
    raws.forEach((r) => merged.get(longer)!.add(r))
    merged.delete(short)
  }

  return [...merged.values()]
    .map((set) => {
      const raw = [...set].sort()
      const best =
        [...raw].sort(
          (a, b) =>
            Number(a.length === MLS_NAME_MAX) - Number(b.length === MLS_NAME_MAX) ||
            (counts[b] ?? 0) - (counts[a] ?? 0) ||
            a.length - b.length,
        )[0] ?? raw[0]!
      return { label: neighborhoodBaseName(best), raw }
    })
    .sort((a, b) => a.label.localeCompare(b.label))
}

export function neighborhoodSlug(label: string): string {
  return label
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
}
