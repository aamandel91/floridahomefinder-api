import { Router, Request, Response, NextFunction } from 'express'
import joi from 'joi'
import { requireAdminApi } from '../middleware/auth.js'
import { listingSearchSchemaKeys } from '../validate/listings.js'
import { getNiches, resetNiche, saveNiche } from '../services/niches.js'

/**
 * Niches for /{city}/{niche} pages.
 *
 *   GET    /niches        public: every niche (built-in + admin-added) with its filter
 *   PUT    /niches/:slug  admin: save a niche (replaces a built-in one with the same slug)
 *   DELETE /niches/:slug  admin: drop the saved version (built-in niches go back to code)
 */
const router = Router()

// Second URL segments that already mean something else under /{city}/.
const RESERVED_SLUGS = ['schools', 'market-report', 'neighborhoods']

const slugSchema = joi
  .string()
  .max(60)
  .pattern(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .pattern(/^\d{5}$/, { invert: true })
  .invalid(...RESERVED_SLUGS)

const nicheSchema = joi.object({
  label: joi.string().trim().min(1).max(80).required(),
  filterType: joi.string().valid('residential', 'condo', 'rental', 'land').required(),
  style: joi.array().items(joi.string().max(60)).max(10),
  minPrice: joi.number().integer().positive(),
  waterfront: joi.string().valid('Y', 'N'),
  search: joi.string().max(100).allow(''),
  minLotSizeSqft: joi.number().integer().positive(),
  // Same rules as GET /listings/search, so a saved niche can never make the
  // page's own search request fail validation.
  params: joi.object().keys(listingSearchSchemaKeys),
  enabled: joi.boolean().default(true),
  minListings: joi.number().integer().min(0).max(1000).default(5),
})

router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.set('Cache-Control', 'public, max-age=60, stale-while-revalidate=300')
    res.json({ niches: await getNiches() })
  } catch (err) {
    next(err)
  }
})

router.put('/:slug', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const slug = slugSchema.validate(req.params['slug'])
    if (slug.error) return res.status(400).json({ error: `Invalid URL name: ${slug.error.message}` })
    const { error, value } = nicheSchema.validate(req.body ?? {})
    if (error) return res.status(400).json({ error: error.message })
    res.json({ niche: await saveNiche({ ...value, slug: slug.value }) })
  } catch (err) {
    next(err)
  }
})

router.delete('/:slug', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    await resetNiche(String(req.params['slug']))
    res.json({ niches: await getNiches() })
  } catch (err) {
    next(err)
  }
})

export default router
