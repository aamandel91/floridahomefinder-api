import type { ICityLifestyle } from '../models/City.js'

/**
 * Admin-edited settings on a city page (the MLS `cities` doc): photo, intro,
 * neighborhood guide, Google title, featured order and hide. The nightly
 * city-page-data-sync never writes these fields.
 */

// Words that describe people, or promise safety or a "type" of buyer (fair
// housing). Same list as the website's city-lifestyle.test.ts.
const FAIR_HOUSING_WORDS =
  /\b(famil(y|ies)|kids?|children|safe(st|ty)?|crime|retire(es|ment)?|young|singles?|couples?|professionals?|exclusive|adults?|church|christian|jewish|ethnic|integrated|walkable to (church|temple))\b/i

// Place names that contain a flagged word but describe a place, not people.
const PLACE_NAME_EXCEPTIONS = /single-family|Young Circle/gi

/** The first fair-housing red-flag word in the text, or null. */
export function fairHousingFlag(text: string): string | null {
  const match = text.replace(PLACE_NAME_EXCEPTIONS, '').match(FAIR_HOUSING_WORDS)
  return match ? match[0] : null
}

export const CITY_PAGE_LIMITS = {
  intro: 2000,
  metaTitle: 120,
  metaDescription: 320,
  heroImageUrl: 1000,
  guideSections: 8,
  neighborhoodsPerSection: 12,
  thingsToDo: 12,
  shortText: 120,
  blurb: 400,
} as const

export type CityPageSettingsUpdate = {
  $set: Record<string, unknown>
  $unset: Record<string, 1>
}

type Result = { ok: true; update: CityPageSettingsUpdate } | { ok: false; message: string }

function text(value: unknown, max: number, label: string): string | Error {
  if (value == null) return ''
  if (typeof value !== 'string') return new Error(`${label} must be text.`)
  const trimmed = value.trim()
  if (trimmed.length > max) return new Error(`${label} is too long (${trimmed.length} of ${max} characters).`)
  return trimmed
}

function parseLifestyle(value: unknown): ICityLifestyle | null | Error {
  if (value == null) return null
  if (typeof value !== 'object') return new Error('Neighborhood guide is not in the right shape.')
  const raw = value as { guide?: unknown; thingsToDo?: unknown }
  const guideIn = Array.isArray(raw.guide) ? raw.guide : []
  const thingsIn = Array.isArray(raw.thingsToDo) ? raw.thingsToDo : []
  if (guideIn.length > CITY_PAGE_LIMITS.guideSections) {
    return new Error(`Use at most ${CITY_PAGE_LIMITS.guideSections} neighborhood guide sections.`)
  }
  if (thingsIn.length > CITY_PAGE_LIMITS.thingsToDo) {
    return new Error(`Use at most ${CITY_PAGE_LIMITS.thingsToDo} things to do.`)
  }

  const guide: ICityLifestyle['guide'] = []
  for (const [i, section] of guideIn.entries()) {
    const s = (section ?? {}) as Record<string, unknown>
    const heading = text(s.heading, CITY_PAGE_LIMITS.shortText, `Guide section ${i + 1} heading`)
    if (heading instanceof Error) return heading
    const blurb = text(s.blurb, CITY_PAGE_LIMITS.blurb, `Guide section ${i + 1} text`)
    if (blurb instanceof Error) return blurb
    const names = Array.isArray(s.neighborhoods) ? s.neighborhoods : []
    const neighborhoods: string[] = []
    for (const name of names) {
      const n = text(name, CITY_PAGE_LIMITS.shortText, `Guide section ${i + 1} neighborhood`)
      if (n instanceof Error) return n
      if (n) neighborhoods.push(n)
    }
    if (neighborhoods.length > CITY_PAGE_LIMITS.neighborhoodsPerSection) {
      return new Error(`Guide section ${i + 1} has more than ${CITY_PAGE_LIMITS.neighborhoodsPerSection} neighborhoods.`)
    }
    if (!heading && !blurb && neighborhoods.length === 0) continue
    if (!heading) return new Error(`Guide section ${i + 1} needs a heading.`)
    guide.push({ heading, blurb, neighborhoods })
  }

  const thingsToDo: ICityLifestyle['thingsToDo'] = []
  for (const [i, thing] of thingsIn.entries()) {
    const t = (thing ?? {}) as Record<string, unknown>
    const name = text(t.name, CITY_PAGE_LIMITS.shortText, `Thing to do ${i + 1} name`)
    if (name instanceof Error) return name
    const blurb = text(t.blurb, CITY_PAGE_LIMITS.blurb, `Thing to do ${i + 1} text`)
    if (blurb instanceof Error) return blurb
    if (!name && !blurb) continue
    if (!name) return new Error(`Thing to do ${i + 1} needs a name.`)
    thingsToDo.push({ name, blurb })
  }

  return { guide, thingsToDo }
}

/**
 * Validate an admin update. Only keys present in the body change, so a quick
 * toggle (hidden, featured) can send just that key.
 */
export function parseCityPageSettings(body: unknown): Result {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const update: CityPageSettingsUpdate = { $set: {}, $unset: {} }
  const has = (key: string) => Object.prototype.hasOwnProperty.call(input, key)
  const setOrUnset = (key: string, value: string) => {
    if (value) update.$set[key] = value
    else update.$unset[key] = 1
  }

  for (const [key, label] of [
    ['intro', 'Intro'],
    ['metaTitle', 'Google title'],
    ['metaDescription', 'Google description'],
    ['heroImageUrl', 'Photo address'],
  ] as const) {
    if (!has(key)) continue
    const value = text(input[key], CITY_PAGE_LIMITS[key], label)
    if (value instanceof Error) return { ok: false, message: value.message }
    if (key === 'heroImageUrl' && value && !/^https:\/\/\S+$/i.test(value)) {
      return { ok: false, message: 'Photo address must start with https://.' }
    }
    setOrUnset(key, value)
  }

  if (has('lifestyle')) {
    const lifestyle = parseLifestyle(input.lifestyle)
    if (lifestyle instanceof Error) return { ok: false, message: lifestyle.message }
    update.$set.lifestyle = lifestyle
  }

  if (has('featured')) update.$set.featured = input.featured === true
  if (has('hidden')) update.$set.hidden = input.hidden === true
  if (has('orderIndex')) {
    const n = Number(input.orderIndex)
    if (!Number.isInteger(n) || n < 0 || n > 999) {
      return { ok: false, message: 'Order must be a whole number from 0 to 999.' }
    }
    update.$set.orderIndex = n
  }

  // Fair housing: buyer-facing copy (page and Google result) never describes
  // who lives somewhere.
  const lifestyle = update.$set.lifestyle as ICityLifestyle | null | undefined
  const copy = [
    ...(['intro', 'metaTitle', 'metaDescription'] as const).map((k) =>
      typeof update.$set[k] === 'string' ? (update.$set[k] as string) : '',
    ),
    ...(lifestyle?.guide ?? []).flatMap((g) => [g.heading, g.blurb]),
    ...(lifestyle?.thingsToDo ?? []).flatMap((t) => [t.name, t.blurb]),
  ].join(' ')
  const flagged = fairHousingFlag(copy)
  if (flagged) {
    return {
      ok: false,
      message: `The word "${flagged}" can read as describing who lives there (fair housing). Describe the homes and places instead.`,
    }
  }

  return { ok: true, update }
}
