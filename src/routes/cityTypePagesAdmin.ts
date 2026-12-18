import { Router, Request, Response, NextFunction } from 'express'
import joi from 'joi'
import {
  BULK_ACTIONS,
  SLUG_PATTERN,
  buildTypePageRows,
  bulkTypePageUpdates,
  parseTypePageEdit,
  type BulkAction,
  type TypePageCity,
} from '../lib/cityTypePages.js'
import { MlsCityModel } from '../models/City.js'
import { getNiches } from '../services/niches.js'

/**
 * Admin > City Type Pages: every /{city}/{type} page (pool homes, condos,
 * 55+ ...) for every city page the site has. A new city gets every type
 * automatically; an admin can turn pages off or on (one at a time or in
 * bulk) and give one its own intro and Google text. Settings live on the
 * city doc (`typePages`), so the website reads them with the city page data.
 *
 *   GET  /city-type-pages-admin                 every row + the type and city lists
 *   PUT  /city-type-pages-admin/:city/:niche    { status?, intro?, metaTitle?, metaDescription? }
 *   POST /city-type-pages-admin/bulk            { pages: [{ city, niche }], action: on | off | clear-text }
 *
 * Mounted behind requireAdminApi.
 */
const router = Router()

router.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const [cities, niches] = await Promise.all([
      MlsCityModel.find({ status: 'published' })
        .select('slug name county hidden subTypeCounts subTypeMedianPrices photoScoreCoverage typePages')
        .sort({ name: 1 })
        .lean<TypePageCity[]>(),
      getNiches(),
    ])
    const enabled = niches.filter((n) => n.enabled)
    res.json({
      rows: buildTypePageRows(cities, enabled),
      types: enabled.map((n) => ({ slug: n.slug, label: n.label })),
      cities: cities.map((c) => ({ slug: c.slug, name: c.name, county: c.county })),
    })
  } catch (err) {
    next(err)
  }
})

const bulkSchema = joi.object({
  pages: joi
    .array()
    .items(joi.object({ city: joi.string().pattern(SLUG_PATTERN).required(), niche: joi.string().pattern(SLUG_PATTERN).required() }))
    .min(1)
    .max(10_000)
    .required(),
  action: joi.string().valid(...BULK_ACTIONS).required(),
})

router.post('/bulk', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = bulkSchema.validate(req.body ?? {})
    if (error) return res.status(400).json({ message: error.message })
    const byCity = bulkTypePageUpdates(value.pages, value.action as BulkAction)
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
    res.json({ ok: true, pages: value.pages.length, cities: result?.matchedCount ?? 0 })
  } catch (err) {
    next(err)
  }
})

router.put('/:city/:niche', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const city = String(req.params['city'])
    const niche = String(req.params['niche'])
    if (!SLUG_PATTERN.test(city)) return res.status(400).json({ message: 'Unknown city.' })
    const parsed = parseTypePageEdit(niche, req.body)
    if ('message' in parsed) return res.status(400).json({ message: parsed.message })
    const { $set, $unset } = parsed.update
    const doc = await MlsCityModel.findOneAndUpdate(
      { slug: city },
      { ...(Object.keys($set).length ? { $set } : {}), ...(Object.keys($unset).length ? { $unset } : {}) },
      { returnDocument: 'after' },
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
