import { Router, Request, Response, NextFunction } from 'express'
import { requireAdminApi } from '../middleware/auth.js'
import joi from 'joi'
import { seoMetaTemplatesService } from '../services/instances.js'
import { SEO_PAGE_TYPES, type SeoPageType } from '../types/seoMetaTemplates.js'

const router = Router()


const upsertSchema = joi.object({
  pageType: joi
    .string()
    .valid(...SEO_PAGE_TYPES)
    .required(),
  titleTemplate: joi.string().min(1).max(500).required(),
  descriptionTemplate: joi.string().min(1).max(2000).required(),
  enabled: joi.boolean().optional(),
})

const livePreviewSchema = joi.object({
  titleTemplate: joi.string().allow('').max(500).required(),
  descriptionTemplate: joi.string().allow('').max(2000).required(),
})

function getService() {
  return seoMetaTemplatesService
}

function isValidPageType(value: unknown): value is SeoPageType {
  return (
    typeof value === 'string' && (SEO_PAGE_TYPES as string[]).includes(value)
  )
}

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const service = getService()
    const templates = await service.getAll()
    res.json({ templates })
  } catch (err) {
    next(err)
  }
})

router.get(
  '/page-type/:pageType',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { pageType } = req.params
      if (!isValidPageType(pageType)) {
        return res.status(400).json({ error: 'Invalid pageType' })
      }

      const service = getService()
      const template = await service.getByPageType(pageType)
      if (!template) {
        return res.status(404).json({ error: 'Template not found' })
      }

      res.json({ template })
    } catch (err) {
      next(err)
    }
  },
)

router.get(
  '/preview/:pageType',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { pageType } = req.params
      if (!isValidPageType(pageType)) {
        return res.status(400).json({ error: 'Invalid pageType' })
      }

      const service = getService()
      const preview = await service.preview(pageType)
      res.json({ preview })
    } catch (err) {
      next(err)
    }
  },
)

router.post(
  '/preview/:pageType',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { pageType } = req.params
      if (!isValidPageType(pageType)) {
        return res.status(400).json({ error: 'Invalid pageType' })
      }

      const { error, value } = livePreviewSchema.validate(req.body)
      if (error) {
        return res.status(400).json({ error: error.message })
      }

      const service = getService()
      const context = await service.getSampleContextForPageType(pageType)
      const title = service.resolveTemplate(value.titleTemplate, context)
      const description = service.resolveTemplate(
        value.descriptionTemplate,
        context,
      )
      res.json({ preview: { title, description, context } })
    } catch (err) {
      next(err)
    }
  },
)

router.post('/', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = upsertSchema.validate(req.body)
    if (error) {
      return res.status(400).json({ error: error.message })
    }

    const userId = req.user?.userId
      ? Number(req.user.userId)
      : undefined
    const service = getService()
    const template = await service.upsert(
      value.pageType,
      {
        titleTemplate: value.titleTemplate,
        descriptionTemplate: value.descriptionTemplate,
        enabled: value.enabled,
      },
      userId,
    )
    res.json({ template })
  } catch (err) {
    next(err)
  }
})

router.delete(
  '/:pageType',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { pageType } = req.params
      if (!isValidPageType(pageType)) {
        return res.status(400).json({ error: 'Invalid pageType' })
      }

      const service = getService()
      const template = await service.resetToDefault(pageType)
      res.json({ template })
    } catch (err) {
      next(err)
    }
  },
)

export default router
