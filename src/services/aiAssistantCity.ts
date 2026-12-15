import { activeCities, mlsPlaceName } from '../config/activeMarkets.js'

/**
 * Repliers NLP often names the city in its summary but returns no city,
 * locationId or `locations` (seen live 2026-12-15 for Boca Raton, Weston and
 * Fort Lauderdale), so the search ran across every city. This finds the
 * city in the prompt itself.
 */

// Active-market entries with no MLS listings under that city name
// (neighborhoods/CDPs, checked live 2026-12-15).
const NOT_MLS_CITIES = new Set([
  'Brickell',
  'Wynwood',
  'Rio',
  'Tradition',
  'White City',
  'Lakewood Park',
])

// Everyday words that are also city names: only a city after "in", "near"...
const NEEDS_PREPOSITION = new Set([
  'Sunrise',
  'Plantation',
  'Homestead',
  'Surfside',
  'Palm Beach',
])

const ALIASES: Record<string, string> = {
  boca: 'Boca Raton',
  delray: 'Delray Beach',
  boynton: 'Boynton Beach',
  pompano: 'Pompano Beach',
  deerfield: 'Deerfield Beach',
  'ft lauderdale': 'Fort Lauderdale',
  'ft. lauderdale': 'Fort Lauderdale',
  wpb: 'West Palm Beach',
  psl: 'Port St Lucie',
  'port saint lucie': 'Port St Lucie',
  'pb gardens': 'Palm Beach Gardens',
}

type Candidate = { phrase: string; city: string; needsPreposition: boolean }

const CANDIDATES: Candidate[] = [
  ...activeCities
    .filter((c) => !NOT_MLS_CITIES.has(c.name))
    .flatMap((c) => {
      const city = mlsPlaceName(c.name)
      const needsPreposition = NEEDS_PREPOSITION.has(c.name)
      const phrases = new Set([c.name.toLowerCase(), city.toLowerCase()])
      return [...phrases].map((phrase) => ({ phrase, city, needsPreposition }))
    }),
  ...Object.entries(ALIASES).map(([phrase, city]) => ({
    phrase,
    city,
    needsPreposition: false,
  })),
].sort((a, b) => b.phrase.length - a.phrase.length) // "West Palm Beach" before "Palm Beach"

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const PREPOSITION = '(?:in|near|around|by|at|en|cerca de)\\s+'

/** MLS city names mentioned in the text, no repeats. */
export function citiesInPrompt(text: string): string[] {
  let rest = ` ${text.toLowerCase().replace(/\s+/g, ' ')} `
  const found: string[] = []
  for (const { phrase, city, needsPreposition } of CANDIDATES) {
    const re = new RegExp(
      `${needsPreposition ? `\\b${PREPOSITION}` : '(?<![\\w.])'}${escape(phrase)}(?![\\w])`,
      'g',
    )
    if (!re.test(rest)) continue
    rest = rest.replace(re, ' ') // so "Palm Beach" can't match inside "West Palm Beach"
    if (!found.includes(city)) found.push(city)
  }
  return found
}

const LOCATION_KEYS = [
  'city',
  'locationId',
  'neighborhood',
  'area',
  'zip',
  'lat',
  'long',
  'map',
  'clubSlug',
]

/**
 * Add `city` when Repliers returned no location: from the prompt, or on a
 * follow-up turn from the latest earlier user message that named a city.
 */
export function applyPromptCity(
  queryParams: Record<string, unknown>,
  prompts: string[],
): Record<string, unknown> {
  if (LOCATION_KEYS.some((k) => queryParams[k] != null && queryParams[k] !== '')) {
    return queryParams
  }
  for (const prompt of prompts) {
    const cities = citiesInPrompt(prompt)
    if (cities.length) {
      return { ...queryParams, city: cities.length === 1 ? cities[0] : cities }
    }
  }
  return queryParams
}
