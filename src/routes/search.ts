import { Router, Request, Response, NextFunction } from 'express'
import { googleService } from '../services/instances.js'
import UnifiedSearchService from '../services/unifiedSearch.js'

const router = Router()

/**
 * GET /api/search/unified?q=QUERY
 *
 * Returns combined search results across:
 *  - Areas    (MongoDB, published only)
 *  - Clubs    (MongoDB, published only)
 *  - Addresses (Google Places, Florida-restricted)
 *  - Cities   (Google Places, Florida-restricted)
 *
 * Every result includes lat/lng so the client can navigate directly to
 * /search/map?{lat},{lng}&z={zoom}.
 */
router.get('/unified', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const q = (req.query.q as string | undefined)?.trim()
    if (!q || q.length < 2) {
      return res.json({ areas: [], clubs: [], addresses: [], cities: [] })
    }
    const svc = new UnifiedSearchService(googleService)
    const results = await svc.search(q)
    res.json(results)
  } catch (err) {
    next(err)
  }
})

export default router
