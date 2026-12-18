/**
 * SEO page health, admin only, mounted at /admin:
 *   GET  /seo-health      latest weekly report
 *   POST /seo-health/run  run it now
 *   GET/DELETE /seo-health/google, POST /seo-health/google/start  owner sign-in for Search Console
 *   POST /just-sold-posts/run  write "Just sold" blog posts now (?dry=1 to preview)
 */
import { Router } from 'express'

import { latestSeoHealth, runSeoHealth } from '../services/seoHealth.js'
import { runJustSoldPosts } from '../services/justSoldPosts.js'
import { authUrl, disconnectGoogle, finishConnect, googleConnection, oauthConfigured } from '../services/gscOAuth.js'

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

// Search Console through the owner's Google sign-in (see gscOAuth.ts).
router.get('/seo-health/google', async (_req, res, next) => {
  try {
    res.json(await googleConnection())
  } catch (err) {
    next(err)
  }
})

router.post('/seo-health/google/start', (req, res) => {
  if (!oauthConfigured()) {
    res.status(400).json({ message: 'Add GSC_OAUTH_CLIENT_SECRET on Render first.' })
    return
  }
  res.json({ url: authUrl(req.get('host') || '') })
})

router.delete('/seo-health/google', async (_req, res, next) => {
  try {
    await disconnectGoogle()
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

/** Google's redirect lands here (no admin header on a browser redirect; the signed state guards it). */
export const seoHealthGoogleCallback = Router().get('/seo-health/google/callback', async (req, res) => {
  const page = (msg: string) =>
    res.type('html').send(`<!doctype html><meta name="viewport" content="width=device-width"><body style="font-family:sans-serif;padding:40px;max-width:560px">${msg}<p>You can close this tab and tap Check now in Admin &gt; Page Health.</p></body>`)
  try {
    if (req.query['error']) return page(`<h2>Google sign-in was cancelled</h2>`)
    const email = await finishConnect(String(req.query['code'] || ''), String(req.query['state'] || ''), req.get('host') || '')
    page(`<h2>Search Console connected</h2><p>Page Health now reads Search Console as ${email ? email.replace(/[<>&]/g, '') : 'your Google account'}.</p>`)
  } catch (err) {
    res.status(400)
    page(`<h2>Could not connect</h2><p>${(err instanceof Error ? err.message : String(err)).replace(/[<>&]/g, '')}</p>`)
  }
})

export default router
