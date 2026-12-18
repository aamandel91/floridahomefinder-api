import { Router, Request, Response, NextFunction } from 'express'
import joi from 'joi'
import { requireAdminApi } from '../middleware/auth.js'
import {
  getSchoolZonePage,
  listSchoolZonePages,
  listSchoolZonePagesForAdmin,
  mergeSchoolZonePages,
  renameSchoolZonePage,
  syncSchoolZonePages,
} from '../services/schoolZonePages.js'

/**
 * School attendance zone pages from the MLS school fields
 * (/{city}/schools/{slug} on the site; see services/schoolZonePages).
 *
 *   GET  /school-zones?city=parkland          public: pages with enough homes (school hub, sitemap)
 *   GET  /school-zones/page/:city/:slug       public: one page, or { redirect } for a merged-away address
 *
 *   GET  /school-zones/admin                  admin: every page with counts and MLS spellings
 *   PUT  /school-zones/admin/:id              admin: { name } rename
 *   POST /school-zones/admin/merge            admin: { targetId, sourceIds } one school
 *   POST /school-zones/admin/sync             admin: refresh from the MLS now (runs nightly too)
 */
const router = Router()

const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/
const id = joi.string().hex().length(24)

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const city = typeof req.query['city'] === 'string' && slugPattern.test(req.query['city']) ? req.query['city'] : undefined
    res.json({ pages: await listSchoolZonePages(city) })
  } catch (err) {
    next(err)
  }
})

router.get('/page/:city/:slug', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { city, slug } = req.params as { city: string; slug: string }
    if (!slugPattern.test(city) || !slugPattern.test(slug)) return res.status(404).json({ error: 'Not found' })
    const found = await getSchoolZonePage(city, slug)
    if (!found) return res.status(404).json({ error: 'Not found' })
    res.json(found)
  } catch (err) {
    next(err)
  }
})

router.get('/admin', requireAdminApi, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ pages: await listSchoolZonePagesForAdmin() })
  } catch (err) {
    next(err)
  }
})

router.put('/admin/:id', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = joi
      .object({ id: id.required(), name: joi.string().trim().min(3).max(100).required() })
      .validate({ id: req.params['id'], name: req.body?.name })
    if (error) return res.status(400).json({ error: error.message })
    const page = await renameSchoolZonePage(value.id, value.name)
    if (!page) return res.status(404).json({ error: 'Not found' })
    res.json({ page })
  } catch (err) {
    next(err)
  }
})

router.post('/admin/merge', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = joi
      .object({ targetId: id.required(), sourceIds: joi.array().items(id).min(1).max(50).required() })
      .validate(req.body ?? {})
    if (error) return res.status(400).json({ error: error.message })
    const result = await mergeSchoolZonePages(value.targetId, value.sourceIds)
    if (!result) return res.status(404).json({ error: 'Pick the school to keep and at least one other' })
    res.json(result)
  } catch (err) {
    next(err)
  }
})

router.post('/admin/sync', requireAdminApi, (_req: Request, res: Response) => {
  void syncSchoolZonePages().catch((err) => console.error('[school-zones] sync failed', err))
  res.status(202).json({ started: true })
})

export default router
