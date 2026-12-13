import { Router } from 'express'
import { coViewRateLimit, requireSiteOrigin } from '../middleware/rateLimit.js'
import { isValidVisitorId } from '../services/alsoViewed.js'
import { recordAreaBrowse, recordSearchBrowse } from '../services/autoSearch.js'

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

export default router
