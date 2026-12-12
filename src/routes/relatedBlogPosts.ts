import { Router, Request, Response, NextFunction } from 'express'
import {
  RelatedBlogPostsService,
  type RelatedPageType,
  type RelatedFetchOpts,
} from '../services/relatedBlogPosts.js'
import { BlogRepository } from '../repository/blogs.js'

const router = Router()

const VALID_PAGE_TYPES: RelatedPageType[] = [
  'city',
  'city_subtype',
  'neighborhood',
  'zip',
  'property_type',
  'search',
]

function getService() {
  return new RelatedBlogPostsService(new BlogRepository())
}

function pickStr(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    return typeof value[0] === 'string' ? value[0] : undefined
  }
  if (typeof value === 'string' && value.length > 0) return value
  return undefined
}

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const query = req.query as Record<string, unknown>
    const pageType = pickStr(query.pageType) as RelatedPageType | undefined

    if (!pageType || !VALID_PAGE_TYPES.includes(pageType)) {
      return res.status(400).json({ error: 'Invalid pageType' })
    }

    const limitRaw = pickStr(query.limit)
    const limit = limitRaw
      ? Math.max(1, Math.min(10, parseInt(limitRaw, 10) || 5))
      : 5

    const opts: RelatedFetchOpts = {
      pageType,
      limit,
    }

    const city = pickStr(query.city)
    if (city) opts.city = city
    const citySlug = pickStr(query.citySlug)
    if (citySlug) opts.citySlug = citySlug
    const subtype = pickStr(query.subtype)
    if (subtype) opts.subtype = subtype
    const neighborhood = pickStr(query.neighborhood)
    if (neighborhood) opts.neighborhood = neighborhood
    const zip = pickStr(query.zip)
    if (zip) opts.zip = zip
    const county = pickStr(query.county)
    if (county) opts.county = county
    const countySlug = pickStr(query.countySlug)
    if (countySlug) opts.countySlug = countySlug
    const propertyType = pickStr(query.propertyType)
    if (propertyType) opts.propertyType = propertyType

    const service = getService()
    const posts = await service.findForPage(opts)

    res.json({ posts })
  } catch (err) {
    next(err)
  }
})

export default router
