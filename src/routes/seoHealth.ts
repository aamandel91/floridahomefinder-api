/**
 * SEO page health, admin only, mounted at /admin:
 *   GET  /seo-health      latest weekly report
 *   POST /seo-health/run  run it now
 *   POST /just-sold-posts/run  write "Just sold" blog posts now (?dry=1 to preview)
 */
import { Router } from 'express'

import { latestSeoHealth, runSeoHealth } from '../services/seoHealth.js'
import { runJustSoldPosts } from '../services/justSoldPosts.js'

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

router.post('/just-sold-posts/run', async (req, res, next) => {
  try {
    res.json({ run: await runJustSoldPosts({ dryRun: req.query['dry'] === '1' }) })
  } catch (err) {
    next(err)
  }
})

export default router
