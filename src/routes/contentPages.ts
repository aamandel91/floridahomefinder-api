import { Router, Request, Response, NextFunction } from 'express'
import { requireAdminApi } from '../middleware/auth.js'
import { ContentPagesService } from '../services/contentPages.js'
import { ContentPagesRepository } from '../repository/contentPages.js'
import type {
  CreateContentPageInput,
  UpdateContentPageInput,
  ContentPageFilters,
} from '../types/contentPage.js'

const router = Router()


function getService() {
  return new ContentPagesService(new ContentPagesRepository())
}

function requireParam(req: Request, name: string): string | null {
  const value = req.params[name]
  if (!value) {
    return null
  }
  return value
}

function requireOrgId(req: Request): bigint {
  return BigInt(req.orgId!)
}

router.get(
  '/sitemap',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      // orgId is a Mongo ObjectId hex string. BigInt() throws on that, which
      // made this route 500 and the static sitemap come back empty.
      const orgId = req.orgId ? String(req.orgId) : ''
      if (!orgId) {
        res.json({ pages: [] })
        return
      }
      const service = getService()
      const pages = await service.getSitemapPages(orgId)
      res.json({ pages })
    } catch (err) {
      next(err)
    }
  },
)

router.get(
  '/templates',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const service = getService()
      const orgId = requireOrgId(req)
      const templates = await service.getTemplates(orgId)
      res.json({ templates })
    } catch (err) {
      next(err)
    }
  },
)

router.get(
  '/slug/:slug',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const service = getService()
      const orgId = requireOrgId(req)
      const slug = requireParam(req, 'slug')
      if (!slug) {
        return res.status(400).json({ error: 'slug is required' })
      }

      const page = await service.getPageBySlug(orgId, slug)

      if (!page) {
        return res.status(404).json({ error: 'Page not found' })
      }

      res.json({ page })
    } catch (err) {
      next(err)
    }
  },
)

router.get(
  '/',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const service = getService()
      const orgId = requireOrgId(req)

      const filters: ContentPageFilters = {
        status: req.query.status as string,
        is_template: req.query.is_template === 'true',
      }

      const pages = await service.getPages(orgId, filters)
      res.json({ pages })
    } catch (err) {
      next(err)
    }
  },
)

router.get(
  '/:id',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const service = getService()
      const orgId = requireOrgId(req)
      const idParam = requireParam(req, 'id')
      if (!idParam) {
        return res.status(400).json({ error: 'id is required' })
      }

      const page = await service.getPageById(orgId, BigInt(idParam))

      if (!page) {
        return res.status(404).json({ error: 'Page not found' })
      }

      res.json({ page })
    } catch (err) {
      next(err)
    }
  },
)

router.post(
  '/',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const service = getService()
      const orgId = requireOrgId(req)
      const input = req.body as CreateContentPageInput

      const page = await service.createPage(orgId, input)
      res.status(201).json({ page })
    } catch (err) {
      next(err)
    }
  },
)

router.patch(
  '/:id',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const service = getService()
      const orgId = requireOrgId(req)
      const idParam = requireParam(req, 'id')
      if (!idParam) {
        return res.status(400).json({ error: 'id is required' })
      }

      const input = req.body as UpdateContentPageInput
      const page = await service.updatePage(orgId, BigInt(idParam), input)
      res.json({ page })
    } catch (err) {
      next(err)
    }
  },
)

router.delete(
  '/:id',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const service = getService()
      const orgId = requireOrgId(req)
      const idParam = requireParam(req, 'id')
      if (!idParam) {
        return res.status(400).json({ error: 'id is required' })
      }

      const success = await service.deletePage(orgId, BigInt(idParam))
      res.json({ success })
    } catch (err) {
      next(err)
    }
  },
)

router.post(
  '/:id/publish',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const service = getService()
      const orgId = requireOrgId(req)
      const idParam = requireParam(req, 'id')
      if (!idParam) {
        return res.status(400).json({ error: 'id is required' })
      }

      const page = await service.publishPage(orgId, BigInt(idParam))
      res.json({ page })
    } catch (err) {
      next(err)
    }
  },
)

router.post(
  '/:id/duplicate',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const service = getService()
      const orgId = requireOrgId(req)
      const idParam = requireParam(req, 'id')
      if (!idParam) {
        return res.status(400).json({ error: 'id is required' })
      }

      const { title } = req.body as { title?: string }

      if (!title) {
        return res.status(400).json({ error: 'Title is required' })
      }

      const page = await service.duplicateFromTemplate(
        orgId,
        BigInt(idParam),
        title,
      )
      res.status(201).json({ page })
    } catch (err) {
      next(err)
    }
  },
)

export default router
