/**
 * Map spoken club names in assistant prompts to published `clubSlug` values (SE3).
 */

export type ClubPromptHint = { name: string; slug: string }

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Longest phrase first so "boca west" wins over "boca". */
export function clubMatchPhrases(club: ClubPromptHint): string[] {
  const phrases = new Set<string>()
  const name = club.name.trim().toLowerCase()
  if (name.length >= 4) phrases.add(name)
  const short = name.replace(/\s+country club\s*$/i, '').trim()
  if (short.length >= 4) phrases.add(short)
  const fromSlug = club.slug
    .replace(/-country-club$/i, '')
    .replace(/-golf-club$/i, '')
    .replace(/-/g, ' ')
    .trim()
  if (fromSlug.length >= 4) phrases.add(fromSlug)
  return [...phrases].sort((a, b) => b.length - a.length)
}

export type ClubPromptMatch = { slug: string; name: string; phrase: string }

export function matchClubSlugInPrompt(
  prompt: string,
  clubs: readonly ClubPromptHint[],
): ClubPromptMatch | null {
  const text = ` ${prompt.toLowerCase().replace(/\s+/g, ' ')} `
  let best: ClubPromptMatch | null = null

  for (const club of clubs) {
    for (const phrase of clubMatchPhrases(club)) {
      const re = new RegExp(`\\b${escapeRegex(phrase)}\\b`)
      if (!re.test(text)) continue
      if (!best || phrase.length > best.phrase.length) {
        best = { slug: club.slug, name: club.name, phrase }
      }
    }
  }
  return best
}

/** Club inventory is scoped by polygon — clear free-text geography NLP emits. */
const CLUB_SCOPE_DROP_KEYS = [
  'city',
  'neighborhood',
  'area',
  'zip',
  'locationId',
  'locationNames',
  'location',
  'lat',
  'long',
  'radius',
  'map',
  'boundary',
] as const

export function applyClubSlugToSearchParams(
  queryParams: Record<string, unknown>,
  clubSlug: string,
): Record<string, unknown> {
  const out = { ...queryParams, clubSlug }
  for (const key of CLUB_SCOPE_DROP_KEYS) {
    delete out[key]
  }
  return out
}