import { fairHousingFlag } from './cityPageSettings.js'
import { PHOTO_SCORE_MIN_COVERAGE, usesPhotoScores, type SubTypeConfig } from '../config/subTypes.js'

/**
 * Admin settings for one /{city}/{type} page (pool homes in Boca Raton, ...).
 * Stored on the MLS city doc under `typePages.{niche slug}`, so the website
 * gets them in the city page data it already loads. The nightly
 * city-page-data-sync never writes this field.
 */
export interface CityTypePageSettings {
  /** Turned off: the page redirects to the city page and is not linked or in the sitemap. */
  off?: boolean
  /** Plain-text paragraphs shown in place of the automatic intro sentence. */
  intro?: string
  /** Google title / description; tokens like {COUNT} work as on city pages. */
  metaTitle?: string
  metaDescription?: string
}

/**
 * City doc fields holding per-page admin settings, keyed by the page's last
 * URL part: type pages (/{city}/{niche}), ZIP pages (/{city}/{zip}) and
 * school zone or district pages (/{city}/schools/{slug}). Same shape for all.
 */
export type AreaPagesField = 'typePages' | 'zipPages' | 'schoolPages'

export const TYPE_PAGE_LIMITS = { intro: 3000, metaTitle: 120, metaDescription: 320 } as const

export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/

type Update = { $set: Record<string, unknown>; $unset: Record<string, 1> }
type Result = { ok: true; update: Update } | { ok: false; message: string }

const TEXT_FIELDS = ['intro', 'metaTitle', 'metaDescription'] as const
const FIELD_NAMES: Record<(typeof TEXT_FIELDS)[number], string> = {
  intro: 'Intro',
  metaTitle: 'Google title',
  metaDescription: 'Google description',
}

/**
 * One page's edit: `status` 'on' | 'off', and text fields where blank clears
 * the field (the page goes back to its automatic text). Keys left out of the
 * body don't change.
 */
export function parseTypePageEdit(niche: string, body: unknown, field: AreaPagesField = 'typePages'): Result {
  if (!SLUG_PATTERN.test(niche)) return { ok: false, message: 'Unknown page type.' }
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>
  const path = (name: string) => `${field}.${niche}.${name}`
  const update: Update = { $set: {}, $unset: {} }

  if ('status' in input) {
    if (input.status === 'off') update.$set[path('off')] = true
    else if (input.status === 'on') update.$unset[path('off')] = 1
    else return { ok: false, message: 'Status must be on or off.' }
  }
  for (const name of TEXT_FIELDS) {
    if (!(name in input)) continue
    const value = input[name]
    if (value != null && typeof value !== 'string') return { ok: false, message: `${FIELD_NAMES[name]} must be text.` }
    const text = typeof value === 'string' ? value.trim() : ''
    if (!text) {
      update.$unset[path(name)] = 1
      continue
    }
    if (text.length > TYPE_PAGE_LIMITS[name]) {
      return { ok: false, message: `${FIELD_NAMES[name]} is too long (${TYPE_PAGE_LIMITS[name]} characters max).` }
    }
    const flag = fairHousingFlag(text)
    if (flag) {
      return { ok: false, message: `${FIELD_NAMES[name]}: "${flag}" can read as describing who should live here (fair housing). Describe the homes and the place instead.` }
    }
    update.$set[path(name)] = text
  }
  if (!Object.keys(update.$set).length && !Object.keys(update.$unset).length) {
    return { ok: false, message: 'Nothing to change.' }
  }
  return { ok: true, update }
}

export const BULK_ACTIONS = ['on', 'off', 'clear-text'] as const
export type BulkAction = (typeof BULK_ACTIONS)[number]

/** One Mongo update per city for a bulk action on many pages. */
export function bulkTypePageUpdates(
  pages: Array<{ city: string; niche: string }>,
  action: BulkAction,
  field: AreaPagesField = 'typePages',
): Map<string, Update> {
  const byCity = new Map<string, Update>()
  for (const { city, niche } of pages) {
    if (!SLUG_PATTERN.test(city) || !SLUG_PATTERN.test(niche)) continue
    const update = byCity.get(city) ?? { $set: {}, $unset: {} }
    const path = (name: string) => `${field}.${niche}.${name}`
    if (action === 'off') update.$set[path('off')] = true
    if (action === 'on') update.$unset[path('off')] = 1
    if (action === 'clear-text') for (const name of TEXT_FIELDS) update.$unset[path(name)] = 1
    byCity.set(city, update)
  }
  return byCity
}

export interface TypePageCity {
  slug: string
  name: string
  county: string
  hidden?: boolean
  subTypeCounts?: Record<string, number>
  subTypeMedianPrices?: Record<string, number>
  photoScoreCoverage?: number | null
  typePages?: Record<string, CityTypePageSettings> | null
}

export interface TypePageNiche extends SubTypeConfig {
  minListings: number
}

export interface TypePageRow {
  citySlug: string
  cityName: string
  county: string
  niche: string
  label: string
  url: string
  /** Homes for sale (or rent) from the nightly count; 0 when the count is missing. */
  count: number
  medianPrice: number | null
  minListings: number
  status: 'on' | 'off'
  hasIntro: boolean
  hasGoogleText: boolean
  inGoogle: boolean
  /** Plain reason the page is or isn't in Google. */
  googleNote: string
}

/** Every city × every niche, with its admin status and whether Google gets it. */
export function buildTypePageRows(cities: TypePageCity[], niches: TypePageNiche[]): TypePageRow[] {
  const rows: TypePageRow[] = []
  for (const city of cities) {
    for (const niche of niches) {
      const settings = city.typePages?.[niche.slug] ?? {}
      const count = city.subTypeCounts?.[niche.slug] ?? 0
      const off = settings.off === true
      const photoGap =
        usesPhotoScores(niche) && (city.photoScoreCoverage ?? 0) < PHOTO_SCORE_MIN_COVERAGE
      let googleNote = 'In Google'
      if (off) googleNote = 'Turned off'
      else if (city.hidden) googleNote = 'City page is hidden'
      else if (photoGap) googleNote = 'Too few listings have photo scores here'
      else if (count < niche.minListings) googleNote = `Fewer than ${niche.minListings} homes`
      rows.push({
        citySlug: city.slug,
        cityName: city.name,
        county: city.county,
        niche: niche.slug,
        label: niche.label,
        url: `/${city.slug}/${niche.slug}`,
        count,
        medianPrice: city.subTypeMedianPrices?.[niche.slug] ?? null,
        minListings: niche.minListings,
        status: off ? 'off' : 'on',
        hasIntro: Boolean(settings.intro),
        hasGoogleText: Boolean(settings.metaTitle || settings.metaDescription),
        inGoogle: googleNote === 'In Google',
        googleNote,
      })
    }
  }
  return rows
}

/** Niche slugs an admin turned off for a city (sitemap, links). */
export function offTypeSlugs(typePages: TypePageCity['typePages']): string[] {
  return Object.entries(typePages ?? {})
    .filter(([, settings]) => settings?.off === true)
    .map(([slug]) => slug)
}
