/**
 * SEO page health, admin only, mounted at /admin:
 *   GET  /seo-health      latest weekly report
 *   POST /seo-health/run  run it now
 */
import { Router } from 'express'

import { latestSeoHealth, runSeoHealth } from '../services/seoHealth.js'

const router = Router()

router.get('/seo-health', async (_req, res, next) => {
  try {
    res.json({ report: await latestSeoHealth() })
  } catch (err) {
    next(err)
  }
})

router.post('/seo-health/run', async (_req, res, next) => {
  try {
    res.json({ report: await runSeoHealth() })
  } catch (err) {
    next(err)
  }
})

export default router
