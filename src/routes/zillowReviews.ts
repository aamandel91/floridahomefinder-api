import { Router, Request, Response } from 'express'

/**
 * GET /api/zillow-reviews — Andy's Zillow agent rating and review count, from
 * Zillow's Agent Reviews API on Bridge Interactive (bridgedataoutput.com).
 *
 * Needs ZILLOW_BRIDGE_TOKEN (Bridge server token with the "Zillow Agent
 * Reviews" dataset approved). ZILLOW_SCREENNAME is the part after
 * zillow.com/profile/ (default AndyMandel). The answer is kept in memory for
 * 12 hours, so new reviews show within a day. Failures are not cached; the
 * endpoint answers 503 and the page hides the Zillow line.
 */

const router = Router()

const CACHE_MS = 12 * 60 * 60 * 1000
const DEFAULT_SCREENNAME = 'AndyMandel'

export interface ZillowReviewsSummary {
  name: string
  rating: number
  count: number
  url: string
}

interface BridgeReviewee {
  AccountIdReviewee?: string
  RevieweeFullName?: string
  RevieweeProfileURL?: string
  AverageReviewRating?: number | string
  ReviewCount?: number | string
}

let cached: { at: number; data: ZillowReviewsSummary } | null = null

/** Reads the reviewee from a Bridge answer; null when it has no reviews. */
export function toZillowSummary(
  bundle: BridgeReviewee[] | undefined,
  screenname: string,
): ZillowReviewsSummary | null {
  const r = bundle?.[0]
  const rating = Number(r?.AverageReviewRating)
  const count = Number(r?.ReviewCount)
  if (!r || !Number.isFinite(rating) || rating <= 0 || !Number.isFinite(count) || count <= 0) return null
  return {
    name: r.RevieweeFullName ?? '',
    rating: Math.round(rating * 10) / 10,
    count: Math.round(count),
    url: r.RevieweeProfileURL || `https://www.zillow.com/profile/${encodeURIComponent(screenname)}/`,
  }
}

async function fetchSummary(): Promise<ZillowReviewsSummary | null> {
  const token = process.env['ZILLOW_BRIDGE_TOKEN']
  if (!token) return null
  const screenname = process.env['ZILLOW_SCREENNAME'] || DEFAULT_SCREENNAME
  const url = `https://api.bridgedataoutput.com/api/v2/reviews/reviewee?RevieweeScreenName=${encodeURIComponent(screenname)}`
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) {
    console.error('[zillow-reviews] bridge reviewee failed', res.status)
    return null
  }
  const body = (await res.json()) as { bundle?: BridgeReviewee[] }
  return toZillowSummary(body.bundle, screenname)
}

router.get('/', async (_req: Request, res: Response) => {
  try {
    if (!cached || Date.now() - cached.at > CACHE_MS) {
      const data = await fetchSummary()
      if (!data) {
        res.status(503).json({ message: 'Zillow reviews unavailable' })
        return
      }
      cached = { at: Date.now(), data }
    }
    res.set('Cache-Control', 'public, max-age=3600')
    res.json(cached.data)
  } catch (err) {
    console.error('[zillow-reviews] error', err)
    res.status(503).json({ message: 'Zillow reviews unavailable' })
  }
})

export default router
