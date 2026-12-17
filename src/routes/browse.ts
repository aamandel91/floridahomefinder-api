import { Router } from 'express'
import { coViewRateLimit, requireSiteOrigin } from '../middleware/rateLimit.js'
import { isValidVisitorId } from '../services/alsoViewed.js'
import { recordAreaBrowse, recordSearchBrowse } from '../services/autoSearch.js'
import { hiddenFor, hideHome, unhideHome } from '../services/hiddenHomes.js'

const router = Router()

/**
 * POST /browse/area  { visitorId, city, neighborhood?, zip?, niche? }
 * Anonymous city / neighborhood / niche page view, for the auto-search.
 */
router.post('/area', requireSiteOrigin, coViewRateLimit, async (req, res, next) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>
    if (!isValidVisitorId(body['visitorId']) || typeof body['city'] !== 'string') {
      return res.status(400).json({ message: 'Invalid view' })
    }
    await recordAreaBrowse(body['visitorId'], body)
    res.status(204).end()
  } catch (err) {
    next(err)
  }
})

/**
 * POST /browse/search  { visitorId, cities?, neighborhood?, zip?, minPrice?, maxPrice?, minBeds? }
 * Anonymous search-page run with a location, for the auto-search.
 */
router.post('/search', requireSiteOrigin, coViewRateLimit, async (req, res, next) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>
    if (!isValidVisitorId(body['visitorId'])) {
      return res.status(400).json({ message: 'Invalid search' })
    }
    await recordSearchBrowse(body['visitorId'], body)
    res.status(204).end()
  } catch (err) {
    next(err)
  }
})

const MLS_RE = /^[A-Za-z0-9-]{3,20}$/

/**
 * POST /browse/hide  { visitorId, mlsNumber, reason?, listing? }
 * "Not for me": hide a home from this visitor (see services/hiddenHomes.ts).
 * Sending it again with a reason adds the reason.
 */
router.post('/hide', requireSiteOrigin, coViewRateLimit, async (req, res, next) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>
    const mls = body['mlsNumber']
    if (!isValidVisitorId(body['visitorId']) || typeof mls !== 'string' || !MLS_RE.test(mls)) {
      return res.status(400).json({ message: 'Invalid home' })
    }
    await hideHome(body['visitorId'], mls, body)
    res.status(204).end()
  } catch (err) {
    next(err)
  }
})

/** POST /browse/unhide  { visitorId, mlsNumber } */
router.post('/unhide', requireSiteOrigin, coViewRateLimit, async (req, res, next) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>
    const mls = body['mlsNumber']
    if (!isValidVisitorId(body['visitorId']) || typeof mls !== 'string' || !MLS_RE.test(mls)) {
      return res.status(400).json({ message: 'Invalid home' })
    }
    await unhideHome(body['visitorId'], mls)
    res.status(204).end()
  } catch (err) {
    next(err)
  }
})

/** GET /browse/hidden?visitorId=  → { homes: [{ mlsNumber, reason? }] } */
router.get('/hidden', requireSiteOrigin, coViewRateLimit, async (req, res, next) => {
  try {
    const visitorId = req.query['visitorId']
    if (!isValidVisitorId(visitorId)) return res.status(400).json({ message: 'Invalid visitor' })
    const rows = await hiddenFor([visitorId])
    res.json({ homes: rows.map((r) => ({ mlsNumber: r.mlsNumber, ...(r.reason ? { reason: r.reason } : {}) })) })
  } catch (err) {
    next(err)
  }
})

export default router
