import { Router, Request, Response } from 'express'

/**
 * GET /api/zillow-reviews — The Mandel Team's Zillow rating and review count,
 * from Zillow's Agent Reviews API on Bridge Interactive (bridgedataoutput.com).
 *
 * Bridge lists each agent separately and has no team total, so this adds up
 * the current team members' counts (rating = review-weighted average) and
 * links to the team lead's profile. Zillow's own "team reviews" number also
 * keeps reviews from agents who have left, so it runs higher.
 *
 * Needs ZILLOW_BRIDGE_TOKEN (Bridge server token, "Zillow Agent Reviews"
 * approved). ZILLOW_TEAM_SCREENNAMES (comma-separated, lead first) overrides
 * the member list below when someone joins or leaves. The answer is kept in
 * memory for 12 hours, so new reviews show within a day. Failures are not
 * cached; the endpoint answers 503 and the page hides the Zillow line.
 */

const router = Router()

const CACHE_MS = 12 * 60 * 60 * 1000
/** Zillow screennames (the part after zillow.com/profile/), team lead first. As of 2026-12-18. */
const DEFAULT_TEAM_SCREENNAMES = [
  'AndyMandel',
  'Cecilia Martin PA',
  'Mary Banatte',
  'alexsaludes8',
  'mmandel77',
  'laura67178',
  'malinarojas',
  'Bobarrah',
  'brodriguez1988',
  'JoshuaKarger',
  'alyssa04332',
]

export interface ZillowReviewsSummary {
  name: string
  rating: number
  count: number
  url: string
}

export interface BridgeReviewee {
  AccountIdReviewee?: string
  RevieweeFullName?: string
  RevieweeProfileURL?: string
  RevieweeScreenName?: string
  AverageReviewRating?: number | string
  ReviewCount?: number | string
}

let cached: { at: number; data: ZillowReviewsSummary } | null = null

/**
 * Team total from the members' Bridge records (lead first); null when none
 * has reviews. Each account counts once.
 */
export function toZillowSummary(members: (BridgeReviewee | undefined)[]): ZillowReviewsSummary | null {
  const seen = new Set<string>()
  let count = 0
  let stars = 0
  for (const m of members) {
    if (!m) continue
    const id = m.AccountIdReviewee ?? m.RevieweeScreenName ?? ''
    if (seen.has(id)) continue
    seen.add(id)
    const n = Number(m.ReviewCount)
    const avg = Number(m.AverageReviewRating)
    if (!Number.isFinite(n) || n <= 0 || !Number.isFinite(avg) || avg <= 0) continue
    count += Math.round(n)
    stars += avg * Math.round(n)
  }
  const lead = members[0]
  if (!lead || count === 0) return null
  return {
    name: lead.RevieweeFullName ?? '',
    rating: Math.round((stars / count) * 10) / 10,
    count,
    url: lead.RevieweeProfileURL || `https://www.zillow.com/profile/${encodeURIComponent(lead.RevieweeScreenName ?? '')}/`,
  }
}

async function fetchReviewee(token: string, screenname: string): Promise<BridgeReviewee | undefined> {
  const url = `https://api.bridgedataoutput.com/api/v2/reviews/reviewee?RevieweeScreenName=${encodeURIComponent(screenname)}`
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  })
  if (!res.ok) throw new Error(`bridge reviewee ${res.status}`)
  const body = (await res.json()) as { bundle?: BridgeReviewee[] }
  const found = body.bundle?.[0]
  if (!found) console.warn('[zillow-reviews] no Zillow profile for', screenname)
  return found
}

async function fetchSummary(): Promise<ZillowReviewsSummary | null> {
  const token = process.env['ZILLOW_BRIDGE_TOKEN']
  if (!token) return null
  const names = (process.env['ZILLOW_TEAM_SCREENNAMES'] ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const screennames = names.length ? names : DEFAULT_TEAM_SCREENNAMES
  const members = await Promise.all(screennames.map((s) => fetchReviewee(token, s)))
  // Without the lead's record there is no profile to link to.
  return members[0] ? toZillowSummary(members) : null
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
