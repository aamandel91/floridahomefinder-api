import { Router, Request, Response, NextFunction } from 'express'
import { requireAdminApi } from '../middleware/auth.js'
import { listZipProfiles, syncZipProfiles } from '../services/zipProfiles.js'

/**
 * South Florida ZIP code hub data.
 *   GET  /zips                public: every ZIP's cost-to-own facts
 *   GET  /zips/:zip           public: one ZIP
 *   POST /zips/admin/sync     admin: refresh now (?hazards=1 also redoes flood shares)
 */
const router = Router()

router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.set('Cache-Control', 'public, max-age=600')
    res.json({ zips: await listZipProfiles() })
  } catch (err) {
    next(err)
  }
})

router.post('/admin/sync', requireAdminApi, (req: Request, res: Response) => {
  const hazards = req.query['hazards'] === '1'
  void syncZipProfiles({ hazards }).catch((err) => console.error('[zip-profiles] sync failed', err))
  res.status(202).json({ started: true, hazards })
})

router.get('/:zip', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const zip = String(req.params['zip'] ?? '')
    if (!/^\d{5}$/.test(zip)) return res.status(400).json({ error: 'invalid zip' })
    const row = (await listZipProfiles()).find((z) => z.zip === zip)
    if (!row) return res.status(404).json({ error: 'not found' })
    res.set('Cache-Control', 'public, max-age=600')
    res.json(row)
  } catch (err) {
    next(err)
  }
})

export default router
