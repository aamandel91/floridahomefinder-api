import { Router, Request, Response } from 'express'

/**
 * GET /api/google-reviews — the team's Google Business Profile rating, review
 * count and newest reviews, from Places API (New), for the FHF homepage.
 *
 * The place is found once by text search (name + address) and the answer is
 * kept in memory for 12 hours, so the homepage adds at most two Google calls
 * a day per server. Failures are not cached; the endpoint answers 503 and the
 * page hides the strip.
 */

const router = Router()

/** The team's Business Profile, as Google lists it. */
const PLACE_QUERY = 'The Mandel Team - Andy Mandel Realtor, 10101 W Sample Rd, Coral Springs, FL 33065'
const CACHE_MS = 12 * 60 * 60 * 1000
const FIELDS = [
  'places.id',
  'places.displayName',
  'places.rating',
  'places.userRatingCount',
  'places.googleMapsUri',
  'places.reviews',
].join(',')

export interface GoogleReview {
  author: string
  rating: number
  text: string
  /** e.g. "2 weeks ago", as Google words it. */
  when: string
}

export interface GoogleReviewsSummary {
  name: string
  rating: number
  count: number
  url: string
  reviews: GoogleReview[]
}

interface PlacesReview {
  rating?: number
  text?: { text?: string }
  originalText?: { text?: string }
  relativePublishTimeDescription?: string
  authorAttribution?: { displayName?: string }
}

interface PlacesPlace {
  id?: string
  displayName?: { text?: string }
  rating?: number
  userRatingCount?: number
  googleMapsUri?: string
  reviews?: PlacesReview[]
}

let cached: { at: number; data: GoogleReviewsSummary } | null = null

/** Picks the team's place from a text search answer; null when it is not there. */
export function toSummary(places: PlacesPlace[] | undefined): GoogleReviewsSummary | null {
  const place = (places ?? []).find((p) => /mandel/i.test(p.displayName?.text ?? ''))
  if (!place || typeof place.rating !== 'number' || typeof place.userRatingCount !== 'number') {
    return null
  }
  return {
    name: place.displayName?.text ?? '',
    rating: place.rating,
    count: place.userRatingCount,
    url: place.googleMapsUri ?? '',
    reviews: (place.reviews ?? [])
      .filter((r) => (r.rating ?? 0) >= 4 && (r.originalText?.text ?? r.text?.text))
      .map((r) => ({
        author: r.authorAttribution?.displayName ?? 'Google user',
        rating: r.rating ?? 0,
        text: (r.originalText?.text ?? r.text?.text ?? '').trim(),
        when: r.relativePublishTimeDescription ?? '',
      })),
  }
}

async function fetchSummary(): Promise<GoogleReviewsSummary | null> {
  // Same server key as config.googlemaps (read here so tests need no app config).
  const key = process.env['GOOGLE_MAPS_API_KEY']
  if (!key) return null
  const res = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': key,
      'X-Goog-FieldMask': FIELDS,
    },
    body: JSON.stringify({ textQuery: PLACE_QUERY, languageCode: 'en', pageSize: 3 }),
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) {
    console.error('[google-reviews] places search failed', res.status)
    return null
  }
  const body = (await res.json()) as { places?: PlacesPlace[] }
  return toSummary(body.places)
}

router.get('/', async (_req: Request, res: Response) => {
  try {
    if (!cached || Date.now() - cached.at > CACHE_MS) {
      const data = await fetchSummary()
      if (!data) {
        res.status(503).json({ message: 'Google reviews unavailable' })
        return
      }
      cached = { at: Date.now(), data }
    }
    res.set('Cache-Control', 'public, max-age=3600')
    res.json(cached.data)
  } catch (err) {
    console.error('[google-reviews] error', err)
    res.status(503).json({ message: 'Google reviews unavailable' })
  }
})

export default router
