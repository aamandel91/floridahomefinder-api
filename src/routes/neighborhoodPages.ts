import { Router, Request, Response, NextFunction } from 'express'
import joi from 'joi'
import { requireAdminApi } from '../middleware/auth.js'
import { cleanBoundary } from '../lib/neighborhoodBoundary.js'
import {
  getCondoBuildingPagesSettings,
  getNeighborhoodPagesSettings,
  getPublicNeighborhoodPage,
  listNeighborhoodPagesForAdmin,
  listPublicNeighborhoodPages,
  NEIGHBORHOOD_BULK_ACTIONS,
  bulkUpdateNeighborhoodPages,
  attachMatchingPages,
  createDrawnSubPage,
  mergeNeighborhoodPages,
  setNeighborhoodParent,
  saveCondoBuildingPagesSettings,
  saveNeighborhoodPagesSettings,
  splitNeighborhoodName,
  syncAllNeighborhoodPages,
  updateNeighborhoodPage,
} from '../services/neighborhoodPages.js'

/**
 * MLS neighborhood pages (/{city}/{neighborhood} on the site).
 *
 *   GET  /neighborhood-pages?city=boca-raton   public: approved pages (city links, sitemap)
 *   GET  /neighborhood-pages/:city/:slug       public: one approved page
 *
 *   GET  /neighborhood-pages/admin             admin: review list (?city&status&kind&qualifies&q)
 *   GET  /neighborhood-pages/admin/settings    admin: price floor + min homes
 *   PUT  /neighborhood-pages/admin/settings
 *   GET  /neighborhood-pages/admin/building-settings   admin: condo building floor
 *   PUT  /neighborhood-pages/admin/building-settings
 *   PUT  /neighborhood-pages/admin/:id         admin: rename / URL / status / write-up / spellings
 *   POST /neighborhood-pages/admin/bulk        admin: { ids, action } one change to many pages
 *   POST /neighborhood-pages/admin/merge       admin: { targetId, sourceIds }
 *   POST /neighborhood-pages/admin/parent      admin: { ids, parentId|null } put under / take off a master community
 *   POST /neighborhood-pages/admin/drawn       admin: { parentId, name, boundary } a sub-neighborhood drawn on the map
 *   POST /neighborhood-pages/admin/:id/attach-matching   admin: put every page with the master's match words under it
 *   POST /neighborhood-pages/admin/:id/split   admin: { mlsName } moves one spelling to its own page
 *   POST /neighborhood-pages/admin/sync        admin: refresh suggestions + stats now
 */
const router = Router()

const slugPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/
const id = joi.string().hex().length(24)

const settingsSchema = joi.object({
  minMedianPrice: joi.number().integer().min(0).max(100_000_000).required(),
  minActive: joi.number().integer().min(0).max(1000).required(),
})

const buildingSettingsSchema = joi.object({
  minMedianPrice: joi.number().integer().min(0).max(100_000_000).required(),
  minSales: joi.number().integer().min(1).max(1000).required(),
  months: joi.number().integer().min(12).max(120).required(),
})

const editSchema = joi
  .object({
    name: joi.string().trim().min(2).max(80),
    // Not a 5-digit zip and not a word that already means something under /{city}/.
    slug: joi
      .string()
      .max(80)
      .pattern(slugPattern)
      .pattern(/^\d{5}$/, { invert: true })
      .invalid('schools', 'market-report', 'neighborhoods', 'near', 'compare'),
    status: joi.string().valid('suggested', 'approved', 'excluded'),
    kind: joi.string().valid('neighborhood', 'building'),
    writeUp: joi.string().allow('').max(20_000),
    writeUpStatus: joi.string().valid('none', 'draft', 'approved'),
    seoTitle: joi.string().allow('').max(200),
    seoDescription: joi.string().allow('').max(400),
    mlsNames: joi.array().items(joi.string().trim().min(1).max(100)).min(1).max(200),
    newMlsNames: joi.array().items(joi.string().trim().min(1).max(100)).max(200),
    ownPage: joi.boolean(),
    matchWords: joi.array().items(joi.string().trim().min(3).max(60)).max(20),
    // Checked by cleanBoundary.
    boundary: joi.array().max(10),
  })
  .min(1)

const BAD_OUTLINE = 'Draw an outline with at least 3 points in Florida'

router.get('/admin', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const q = req.query
    res.json(
      await listNeighborhoodPagesForAdmin({
        citySlug: typeof q['city'] === 'string' ? q['city'] : undefined,
        status: typeof q['status'] === 'string' ? q['status'] : undefined,
        kind: typeof q['kind'] === 'string' ? q['kind'] : undefined,
        qualifies: q['qualifies'] === '1' || q['qualifies'] === 'true',
        q: typeof q['q'] === 'string' ? q['q'].slice(0, 100) : undefined,
        group: typeof q['group'] === 'string' ? q['group'] : undefined,
        parentId: typeof q['parent'] === 'string' && /^[a-f0-9]{24}$/.test(q['parent']) ? q['parent'] : undefined,
        limit: Number(q['limit']) || undefined,
      }),
    )
  } catch (err) {
    next(err)
  }
})

router.get('/admin/settings', requireAdminApi, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ settings: await getNeighborhoodPagesSettings() })
  } catch (err) {
    next(err)
  }
})

router.put('/admin/settings', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = settingsSchema.validate(req.body ?? {})
    if (error) return res.status(400).json({ error: error.message })
    res.json({ settings: await saveNeighborhoodPagesSettings(value, req.user?.email) })
  } catch (err) {
    next(err)
  }
})

router.get('/admin/building-settings', requireAdminApi, async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ settings: await getCondoBuildingPagesSettings() })
  } catch (err) {
    next(err)
  }
})

router.put('/admin/building-settings', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = buildingSettingsSchema.validate(req.body ?? {})
    if (error) return res.status(400).json({ error: error.message })
    res.json({ settings: await saveCondoBuildingPagesSettings(value, req.user?.email) })
  } catch (err) {
    next(err)
  }
})

router.post('/admin/sync', requireAdminApi, (_req: Request, res: Response) => {
  void syncAllNeighborhoodPages().catch((err) => console.error('[neighborhood-pages] sync failed', err))
  res.status(202).json({ started: true })
})

const bulkSchema = joi.object({
  ids: joi.array().items(id).min(1).max(5000).required(),
  action: joi.string().valid(...NEIGHBORHOOD_BULK_ACTIONS).required(),
})

router.post('/admin/bulk', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = bulkSchema.validate(req.body ?? {})
    if (error) return res.status(400).json({ error: error.message })
    res.json(await bulkUpdateNeighborhoodPages(value.ids, value.action, req.user?.email))
  } catch (err) {
    next(err)
  }
})

router.post('/admin/merge', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    // The final page's name and details come with the merge (Andy 2026-12-18): no merging first, fixing after.
    const finalSchema = joi.object({
      name: editSchema.extract('name').required(),
      ...Object.fromEntries(
        (['slug', 'kind', 'writeUp', 'writeUpStatus', 'seoTitle', 'seoDescription'] as const).map((k) => [k, editSchema.extract(k)]),
      ),
    })
    const { error, value } = joi
      .object({
        targetId: id.required(),
        sourceIds: joi.array().items(id).min(1).max(50).required(),
        final: finalSchema.required().messages({ 'any.required': 'Pick the final page name before merging' }),
      })
      .validate(req.body ?? {})
    if (error) return res.status(400).json({ error: error.message })
    const page = await mergeNeighborhoodPages(value.targetId, value.sourceIds, value.final, req.user?.email)
    if (!page) return res.status(404).json({ error: 'Page not found' })
    if ('error' in page) return res.status(409).json(page)
    res.json({ page })
  } catch (err) {
    next(err)
  }
})

router.post('/admin/parent', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = joi
      .object({ ids: joi.array().items(id).min(1).max(500).required(), parentId: id.allow(null).required() })
      .validate(req.body ?? {})
    if (error) return res.status(400).json({ error: error.message })
    const result = await setNeighborhoodParent(value.ids, value.parentId)
    if ('error' in result) return res.status(400).json(result)
    res.json(result)
  } catch (err) {
    next(err)
  }
})

router.post('/admin/drawn', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = joi
      .object({ parentId: id.required(), name: joi.string().trim().min(2).max(80).required(), boundary: joi.array().max(10).required() })
      .validate(req.body ?? {})
    if (error) return res.status(400).json({ error: error.message })
    const boundary = cleanBoundary(value.boundary)
    if (!boundary) return res.status(400).json({ error: BAD_OUTLINE })
    const result = await createDrawnSubPage(value.parentId, value.name, boundary, req.user?.email)
    if ('error' in result) return res.status(400).json(result)
    res.json({ page: result })
  } catch (err) {
    next(err)
  }
})

router.post('/admin/:id/attach-matching', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = id.required().validate(req.params['id'])
    if (error) return res.status(400).json({ error: error.message })
    const result = await attachMatchingPages(value)
    if ('error' in result) return res.status(400).json(result)
    res.json(result)
  } catch (err) {
    next(err)
  }
})

router.post('/admin/:id/split', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = joi
      .object({ id: id.required(), mlsName: joi.string().min(1).max(100).required() })
      .validate({ id: req.params['id'], mlsName: req.body?.mlsName })
    if (error) return res.status(400).json({ error: error.message })
    const page = await splitNeighborhoodName(value.id, value.mlsName)
    if (!page) return res.status(404).json({ error: 'Page or spelling not found (a page keeps at least one)' })
    res.json({ page })
  } catch (err) {
    next(err)
  }
})

router.put('/admin/:id', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    if (id.validate(req.params['id']).error) return res.status(400).json({ error: 'Invalid id' })
    const { error, value } = editSchema.validate(req.body ?? {})
    if (error) return res.status(400).json({ error: error.message })
    if (value.boundary) {
      value.boundary = cleanBoundary(value.boundary)
      if (!value.boundary) return res.status(400).json({ error: BAD_OUTLINE })
    }
    const result = await updateNeighborhoodPage(req.params['id']!, value, req.user?.email)
    if (!result) return res.status(404).json({ error: 'Page not found' })
    if ('error' in result) return res.status(409).json(result)
    res.json({ page: result })
  } catch (err) {
    next(err)
  }
})

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const city = typeof req.query['city'] === 'string' ? req.query['city'] : undefined
    if (city && !slugPattern.test(city)) return res.status(400).json({ error: 'Invalid city' })
    res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600')
    res.json({ pages: await listPublicNeighborhoodPages(city) })
  } catch (err) {
    next(err)
  }
})

router.get('/:city/:slug', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { city, slug } = req.params as { city: string; slug: string }
    if (!slugPattern.test(city) || !slugPattern.test(slug)) return res.status(404).json({ error: 'Not found' })
    const page = await getPublicNeighborhoodPage(city, slug)
    if (!page) return res.status(404).json({ error: 'Not found' })
    res.set('Cache-Control', 'public, max-age=300, stale-while-revalidate=3600')
    res.json({ page })
  } catch (err) {
    next(err)
  }
})

export default router
