/**
 * SEO page health (Andy 2026-12-17, Sierra webinar: "local touch" list and
 * thin-page guardrails).
 *
 * Weekly, from Google Search Console (last 28 days vs the 28 before):
 * - Almost page 1: pages ranking 8-20 with real impressions. Adding your own
 *   photos and a few lines in your own voice is what moves these.
 * - Slipping: pages that dropped 3+ positions or lost 40%+ of clicks. Time to
 *   refresh numbers and add something new.
 * And from the site's own counts:
 * - Hidden for thin data: city niche pages below their minimum listings. The
 *   site already noindexes these on its own and puts them back in Google when
 *   the listings return; this list just shows which ones are out right now.
 *
 * Search Console needs a Google service account with read access to the
 * property: GSC_SERVICE_ACCOUNT_JSON (the key file's JSON) and GSC_SITE_URL
 * ("sc-domain:floridahomefinder.com" or "https://www.floridahomefinder.com/").
 * Or, when Google won't let the service account be added, the owner's own
 * sign-in from Admin > Page Health (gscOAuth.ts), which wins when connected.
 */
import { createSign } from 'node:crypto'

import mongoose from 'mongoose'

import { MlsCityModel } from '../models/City.js'
import { getNiches } from './niches.js'
import { oauthAccessToken } from './gscOAuth.js'

export const HEALTH_RULES = {
  days: 28,
  /** Search Console data lags about 2-3 days. */
  lagDays: 3,
  almost: { minPosition: 8, maxPosition: 20, minImpressions: 30 },
  slipping: { positionDrop: 3, minPrevImpressions: 30, clickDrop: 0.4, minPrevClicks: 10 },
  maxRows: 50,
} as const

export type GscRow = { page: string; clicks: number; impressions: number; position: number; topQuery?: string }
export type HealthRow = GscRow & { prevPosition?: number; prevClicks?: number; prevImpressions?: number; action: string }
export type SeoHealthReport = {
  ranAt: Date
  range: { start: string; end: string; prevStart: string; prevEnd: string } | null
  searchConsole: 'ok' | 'not_configured' | 'error'
  error?: string
  almostPage1: HealthRow[]
  slipping: HealthRow[]
  thinHidden: Array<{ page: string; city: string; niche: string; listings: number; needs: number }>
}

const COLLECTION = 'seo_health_runs'
const DAY = 86_400_000

const ymd = (d: Date) => d.toISOString().slice(0, 10)

export function healthRanges(now: Date) {
  const end = new Date(now.getTime() - HEALTH_RULES.lagDays * DAY)
  const start = new Date(end.getTime() - (HEALTH_RULES.days - 1) * DAY)
  const prevEnd = new Date(start.getTime() - DAY)
  const prevStart = new Date(prevEnd.getTime() - (HEALTH_RULES.days - 1) * DAY)
  return { start: ymd(start), end: ymd(end), prevStart: ymd(prevStart), prevEnd: ymd(prevEnd) }
}

/** Pure (tested): the two lists from this period's and last period's rows. */
export function classifyPages(current: GscRow[], previous: GscRow[]): { almostPage1: HealthRow[]; slipping: HealthRow[] } {
  const prev = new Map(previous.map((r) => [r.page, r]))
  const a = HEALTH_RULES.almost
  const s = HEALTH_RULES.slipping
  const almostPage1: HealthRow[] = []
  const slipping: HealthRow[] = []
  for (const r of current) {
    const p = prev.get(r.page)
    const withPrev = { ...r, prevPosition: p?.position, prevClicks: p?.clicks, prevImpressions: p?.impressions }
    if (r.position >= a.minPosition && r.position <= a.maxPosition && r.impressions >= a.minImpressions) {
      almostPage1.push({ ...withPrev, action: 'Add your own photos and a few lines in your own voice (what buyers ask you about here).' })
    }
    if (p) {
      const dropped = p.impressions >= s.minPrevImpressions && r.position - p.position >= s.positionDrop
      const lostClicks = p.clicks >= s.minPrevClicks && r.clicks <= p.clicks * (1 - s.clickDrop)
      if (dropped || lostClicks) {
        slipping.push({ ...withPrev, action: 'Refresh it: check the numbers, add a recent local note or photos.' })
      }
    }
  }
  // Gone entirely from this period's data after real traffic last period.
  const seen = new Set(current.map((r) => r.page))
  for (const p of previous) {
    if (!seen.has(p.page) && p.clicks >= s.minPrevClicks) {
      slipping.push({ page: p.page, clicks: 0, impressions: 0, position: 0, topQuery: p.topQuery, prevPosition: p.position, prevClicks: p.clicks, prevImpressions: p.impressions, action: 'Dropped out of Google results: check the page loads and is still indexable.' })
    }
  }
  almostPage1.sort((x, y) => y.impressions - x.impressions)
  slipping.sort((x, y) => (y.prevClicks || 0) - (x.prevClicks || 0))
  return { almostPage1: almostPage1.slice(0, HEALTH_RULES.maxRows), slipping: slipping.slice(0, HEALTH_RULES.maxRows) }
}

// ── Search Console ──────────────────────────────────────────────────────────

type ServiceAccount = { client_email: string; private_key: string; token_uri?: string }

function serviceAccount(): ServiceAccount | null {
  const raw = process.env['GSC_SERVICE_ACCOUNT_JSON']
  if (!raw || !process.env['GSC_SITE_URL']) return null
  try {
    const sa = JSON.parse(raw) as ServiceAccount
    return sa.client_email && sa.private_key ? sa : null
  } catch {
    return null
  }
}

const b64url = (v: string | Buffer) => Buffer.from(v).toString('base64url')

async function accessToken(sa: ServiceAccount): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const tokenUri = sa.token_uri || 'https://oauth2.googleapis.com/token'
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))
  const claims = b64url(
    JSON.stringify({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/webmasters.readonly',
      aud: tokenUri,
      iat: now,
      exp: now + 3600,
    }),
  )
  const signer = createSign('RSA-SHA256')
  signer.update(`${head}.${claims}`)
  const jwt = `${head}.${claims}.${b64url(signer.sign(sa.private_key))}`
  const res = await fetch(tokenUri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  })
  const body = (await res.json()) as { access_token?: string; error_description?: string; error?: string }
  if (!res.ok || !body.access_token) throw new Error(`Google token: ${body.error_description || body.error || res.status}`)
  return body.access_token
}

async function gscQuery(token: string, start: string, end: string, dimensions: string[]): Promise<Array<{ keys: string[]; clicks: number; impressions: number; position: number }>> {
  const site = encodeURIComponent(process.env['GSC_SITE_URL'] || '')
  const res = await fetch(`https://www.googleapis.com/webmasters/v3/sites/${site}/searchAnalytics/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ startDate: start, endDate: end, dimensions, rowLimit: 25000, dataState: 'final' }),
  })
  const body = (await res.json()) as { rows?: Array<{ keys: string[]; clicks: number; impressions: number; position: number }>; error?: { message?: string } }
  if (!res.ok) throw new Error(`Search Console: ${body.error?.message || res.status}`)
  return body.rows || []
}

async function pagesFor(token: string, start: string, end: string): Promise<GscRow[]> {
  const [pages, pageQueries] = await Promise.all([
    gscQuery(token, start, end, ['page']),
    gscQuery(token, start, end, ['page', 'query']),
  ])
  const top = new Map<string, { q: string; imp: number }>()
  for (const r of pageQueries) {
    const [page, q] = r.keys
    if (!page || !q) continue
    const cur = top.get(page)
    if (!cur || r.impressions > cur.imp) top.set(page, { q, imp: r.impressions })
  }
  return pages.map((r) => ({
    page: r.keys[0] || '',
    clicks: r.clicks,
    impressions: r.impressions,
    position: Math.round(r.position * 10) / 10,
    topQuery: top.get(r.keys[0] || '')?.q,
  }))
}

// ── Thin pages ──────────────────────────────────────────────────────────────

async function thinHidden(): Promise<SeoHealthReport['thinHidden']> {
  const [niches, cities] = await Promise.all([
    getNiches(),
    MlsCityModel.find({}, { name: 1, slug: 1, subTypeCounts: 1 }).lean(),
  ])
  const out: SeoHealthReport['thinHidden'] = []
  for (const c of cities) {
    const counts = (c.subTypeCounts || {}) as Record<string, number>
    if (!Object.keys(counts).length) continue
    for (const n of niches) {
      if (!n.enabled) continue
      const listings = counts[n.slug] ?? 0
      if (listings < n.minListings && listings > 0) {
        out.push({ page: `/${c.slug}/${n.slug}`, city: c.name, niche: n.label, listings, needs: n.minListings })
      }
    }
  }
  return out.sort((a, b) => b.listings - a.listings).slice(0, 200)
}

// ── Run + read ──────────────────────────────────────────────────────────────

function db(): mongoose.mongo.Db {
  const d = mongoose.connection.db
  if (!d) throw new Error('Database not connected')
  return d
}

export async function runSeoHealth(now = new Date()): Promise<SeoHealthReport> {
  const report: SeoHealthReport = { ranAt: now, range: null, searchConsole: 'not_configured', almostPage1: [], slipping: [], thinHidden: [] }
  report.thinHidden = await thinHidden()
  const sa = serviceAccount()
  const viaOwner = await oauthAccessToken().catch((err) => {
    report.error = (err instanceof Error ? err.message : String(err)).slice(0, 300)
    report.searchConsole = 'error'
    return null
  })
  if (process.env['GSC_SITE_URL'] && (viaOwner || sa)) {
    const range = healthRanges(now)
    report.range = range
    try {
      const token = viaOwner || (await accessToken(sa as ServiceAccount))
      const [cur, prev] = await Promise.all([pagesFor(token, range.start, range.end), pagesFor(token, range.prevStart, range.prevEnd)])
      Object.assign(report, classifyPages(cur, prev))
      report.searchConsole = 'ok'
      delete report.error
    } catch (err) {
      report.searchConsole = 'error'
      report.error = (err instanceof Error ? err.message : String(err)).slice(0, 300)
    }
  }
  const col = db().collection<SeoHealthReport>(COLLECTION)
  await col.insertOne({ ...report })
  await col.createIndex({ ranAt: 1 }, { expireAfterSeconds: 180 * DAY / 1000 })
  return report
}

export async function latestSeoHealth(): Promise<SeoHealthReport | null> {
  const doc = await db().collection<SeoHealthReport>(COLLECTION).find({}, { projection: { _id: 0 } }).sort({ ranAt: -1 }).limit(1).next()
  return doc
}
