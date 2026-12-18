import { Router, Request, Response, NextFunction } from 'express'
import { DEFAULT_SITE_PAGES, SITE_PAGE_SECTIONS } from '../config/sitePages/index.js'
import {
  mergeSitePages,
  normalizeSitePagePath,
  parseSitePageInput,
  sectionPages,
  type SitePage,
} from '../lib/sitePages.js'
import { SitePageModel } from '../models/SitePage.js'

/**
 * Content pages such as /mortgage and /mortgage/fha-loans-florida.
 *
 * Public:
 *   GET /site-pages/page?path=mortgage/fha-loans-florida   one published page (404 if none)
 *   GET /site-pages/section/mortgage                       the section's published pages, no text
 * Admin (Admin > Content Pages, mounted behind requireAdminApi):
 *   GET    /site-pages-admin                 every page, built-in and added, with its text
 *   PUT    /site-pages-admin                 save one page { path, title, ... }
 *   DELETE /site-pages-admin?path=...        built-in page: back to the original; added page: removed
 */
async function allPages(): Promise<SitePage[]> {
  const saved = await SitePageModel.find({}).lean()
  return mergeSitePages(DEFAULT_SITE_PAGES, saved)
}

export const sitePagesPublicRouter = Router()

sitePagesPublicRouter.get('/page', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const path = normalizeSitePagePath(req.query.path)
    if (!path) return res.status(404).json({ message: 'Page not found' })
    const page = (await allPages()).find((p) => p.path === path && p.published)
    if (!page) return res.status(404).json({ message: 'Page not found' })
    res.set('Cache-Control', 'public, max-age=60')
    res.json({ page })
  } catch (err) {
    next(err)
  }
})

sitePagesPublicRouter.get('/section/:section', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const section = req.params.section
    if (!(SITE_PAGE_SECTIONS as readonly string[]).includes(section)) {
      return res.status(404).json({ message: 'Section not found' })
    }
    res.set('Cache-Control', 'public, max-age=60')
    res.json({ pages: sectionPages(await allPages(), section) })
  } catch (err) {
    next(err)
  }
})

export const sitePagesAdminRouter = Router()

sitePagesAdminRouter.get('/', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ pages: await allPages(), sections: SITE_PAGE_SECTIONS })
  } catch (err) {
    next(err)
  }
})

sitePagesAdminRouter.put('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const parsed = parseSitePageInput(req.body)
    if (parsed.ok === false) return res.status(400).json({ message: parsed.message })
    await SitePageModel.findOneAndUpdate(
      { path: parsed.page.path },
      { $set: { ...parsed.page, updatedAt: new Date() } },
      { upsert: true, new: true },
    )
    const page = (await allPages()).find((p) => p.path === parsed.page.path)
    res.json({ page })
  } catch (err) {
    next(err)
  }
})

sitePagesAdminRouter.delete('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const path = normalizeSitePagePath(req.query.path)
    if (!path) return res.status(400).json({ message: 'Unknown page' })
    await SitePageModel.deleteOne({ path })
    res.json({ ok: true, page: (await allPages()).find((p) => p.path === path) ?? null })
  } catch (err) {
    next(err)
  }
})
