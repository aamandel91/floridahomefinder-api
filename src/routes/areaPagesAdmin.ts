import { Router, Request, Response, NextFunction } from 'express'
import joi from 'joi'
import {
  BULK_ACTIONS,
  SLUG_PATTERN,
  bulkTypePageUpdates,
  parseTypePageEdit,
  type AreaPagesField,
  type BulkAction,
} from '../lib/cityTypePages.js'
import { MlsCityModel } from '../models/City.js'

/**
 * Admin > ZIP & School Pages: per-page settings for /{city}/{zip} and
 * /{city}/schools/{slug} pages, the same as City Type Pages: turn a page off
 * (it redirects to the city page and leaves the sitemap), give it its own
 * intro and Google text. Stored on the city doc (`zipPages`, `schoolPages`),
 * so the website reads them with the city page data it already loads.
 *
 *   GET  /area-pages-admin/:kind              kind zip | school: every published city with its counts and settings
 *   PUT  /area-pages-admin/:kind/:city/:key   { status?, intro?, metaTitle?, metaDescription? }
 *   POST /area-pages-admin/:kind/bulk         { pages: [{ city, key }], action: on | off | clear-text }
 *
 * The website builds the school rows from its own school list. Mounted behind requireAdminApi.
 */
const router = Router()

const FIELDS: Record<string, AreaPagesField> = { zip: 'zipPages', school: 'schoolPages' }

function fieldFor(req: Request, res: Response): AreaPagesField | null {
  const field = FIELDS[String(req.params['kind'])]
  if (!field) res.status(404).json({ message: 'Unknown page kind.' })
  return field ?? null
}

router.get('/:kind', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const field = fieldFor(req, res)
    if (!field) return
    const cities = await MlsCityModel.find({ status: 'published' })
      .select(`slug name county hidden zipCounts ${field}`)
      .sort({ name: 1 })
      .lean()
    res.json({
      cities: cities.map((c) => ({
        slug: c.slug,
        name: c.name,
        county: c.county,
        hidden: c.hidden === true,
        ...(field === 'zipPages' ? { zipCounts: c.zipCounts ?? {} } : {}),
        pages: c[field] ?? {},
      })),
    })
  } catch (err) {
    next(err)
  }
})

const bulkSchema = joi.object({
  pages: joi
    .array()
    .items(joi.object({ city: joi.string().pattern(SLUG_PATTERN).required(), key: joi.string().pattern(SLUG_PATTERN).required() }))
    .min(1)
    .max(10_000)
    .required(),
  action: joi.string().valid(...BULK_ACTIONS).required(),
})

router.post('/:kind/bulk', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const field = fieldFor(req, res)
    if (!field) return
    const { error, value } = bulkSchema.validate(req.body ?? {})
    if (error) return res.status(400).json({ message: error.message })
    const pages = (value.pages as Array<{ city: string; key: string }>).map((p) => ({ city: p.city, niche: p.key }))
    const byCity = bulkTypePageUpdates(pages, value.action as BulkAction, field)
    const ops = [...byCity].map(([slug, { $set, $unset }]) => ({
      updateOne: {
        filter: { slug },
        update: {
          ...(Object.keys($set).length ? { $set } : {}),
          ...(Object.keys($unset).length ? { $unset } : {}),
        },
      },
    }))
    const result = ops.length ? await MlsCityModel.bulkWrite(ops, { ordered: false }) : null
    res.json({ ok: true, pages: pages.length, cities: result?.matchedCount ?? 0 })
  } catch (err) {
    next(err)
  }
})

router.put('/:kind/:city/:key', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const field = fieldFor(req, res)
    if (!field) return
    const city = String(req.params['city'])
    if (!SLUG_PATTERN.test(city)) return res.status(400).json({ message: 'Unknown city.' })
    const parsed = parseTypePageEdit(String(req.params['key']), req.body, field)
    if ('message' in parsed) return res.status(400).json({ message: parsed.message })
    const { $set, $unset } = parsed.update
    const doc = await MlsCityModel.findOneAndUpdate(
      { slug: city },
      { ...(Object.keys($set).length ? { $set } : {}), ...(Object.keys($unset).length ? { $unset } : {}) },
      { new: true },
    )
      .select('slug')
      .lean()
    if (!doc) return res.status(404).json({ message: 'This city has no page data yet. It appears after the nightly update.' })
    res.json({ ok: true })
  } catch (err) {
    next(err)
  }
})

export default router
