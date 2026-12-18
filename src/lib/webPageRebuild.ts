import jwt from 'jsonwebtoken'
import mongoose from 'mongoose'
import { jwtKeys } from '../middleware/auth.js'
import { UserRole } from '../constants.js'
import { NeighborhoodPageModel, type INeighborhoodPage } from '../models/NeighborhoodPage.js'

/**
 * Live neighborhood pages are cached for a day. The admin screen rebuilds the
 * ones it changes from the browser; changes made through the MCP ask the
 * website to do the same from here (Andy 2026-12-18).
 *
 * WEB_URL: the website (https://floridahomefinder-web.vercel.app until
 * floridahomefinder.com points at it). WEB_FIREWALL_BYPASS: the value of the
 * x-fhf-health header that Vercel's firewall lets through (servers get a
 * bot check otherwise). Without WEB_URL nothing is sent.
 */
const webUrl = () => process.env['WEB_URL']?.trim().replace(/\/$/, '') || null

/** /city/slug of these pages and of the masters they sit under. */
export async function neighborhoodPagePaths(ids: unknown[]): Promise<string[]> {
  const valid = ids.map(String).filter((id) => mongoose.Types.ObjectId.isValid(id))
  if (!valid.length) return []
  const pages = await NeighborhoodPageModel.find({ _id: { $in: valid } }, { citySlug: 1, slug: 1, parentId: 1 }).lean<INeighborhoodPage[]>()
  const masters = await NeighborhoodPageModel.find(
    { _id: { $in: pages.map((p) => p.parentId).filter(Boolean) } },
    { citySlug: 1, slug: 1 },
  ).lean<INeighborhoodPage[]>()
  return [...new Set([...pages, ...masters].map((p) => `/${p.citySlug}/${p.slug}`))]
}

/**
 * Asks the website to rebuild these pages now. Best effort: returns how many
 * it rebuilt, or null when WEB_URL is unset or the website did not answer.
 */
export async function rebuildWebPages(paths: string[]): Promise<number | null> {
  const base = webUrl()
  const list = [...new Set(paths)]
  if (!base || !list.length) return base ? 0 : null
  const bypass = process.env['WEB_FIREWALL_BYPASS']?.trim()
  let done = 0
  try {
    // A 2-minute admin token, signed like the admin sign-in's: the website's page rebuild route needs one.
    const token = jwt.sign({ sub: 'mcp-page-rebuild', role: UserRole.Admin }, jwtKeys.private, { algorithm: 'RS256', expiresIn: '2m' })
    for (let i = 0; i < list.length; i += 200) {
      const res = await fetch(`${base}/api/admin/neighborhood-pages/revalidate`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${token}`,
          ...(bypass ? { 'x-fhf-health': bypass } : {}),
        },
        body: JSON.stringify({ paths: list.slice(i, i + 200) }),
        signal: AbortSignal.timeout(10_000),
      })
      if (!res.ok) throw new Error(`website answered ${res.status}`)
      done += Number(((await res.json()) as { revalidated?: number }).revalidated ?? 0)
    }
    return done
  } catch (err) {
    console.warn('[web-page-rebuild] live pages not rebuilt; they refresh within a day', err instanceof Error ? err.message : err)
    return null
  }
}
