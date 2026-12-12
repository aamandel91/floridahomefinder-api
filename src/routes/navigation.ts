import { Router, Request, Response, NextFunction } from 'express'
import { requireAdminApi } from '../middleware/auth.js'
import { NavigationService } from '../services/navigation.js'
import { NavigationRepository } from '../repository/navigation.js'
import type {
  CreateNavigationItemInput,
  UpdateNavigationItemInput,
  NavigationFilters,
} from '../types/navigation.js'

const router = Router()


function getService() {
  return new NavigationService(new NavigationRepository())
}

function requireId(req: Request): string | null {
  const id = req.params.id
  if (!id) {
    return null
  }
  return id
}

function requireOrgId(req: Request): bigint {
  return BigInt(req.orgId!)
}

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const service = getService()
    const orgId = requireOrgId(req)

    const filters: NavigationFilters = {}

    if (req.query.position) {
      filters.position = req.query.position as string
    }

    if (req.query.is_visible !== undefined) {
      filters.visible = req.query.is_visible === 'true'
    }

    const items = await service.getItems(orgId, filters)
    res.json({ items })
  } catch (err) {
    next(err)
  }
})

router.post(
  '/reorder',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const service = getService()
      const orgId = requireOrgId(req)
      const { position, itemIds } = req.body as {
        position?: string
        itemIds?: string[]
      }

      if (!position || !itemIds || !Array.isArray(itemIds)) {
        return res.status(400).json({
          error: 'Position and itemIds array are required',
        })
      }

      const items = await service.reorderItems(
        orgId,
        position,
        itemIds.map((id) => BigInt(id)),
      )
      res.json({ items })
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
      const idParam = requireId(req)
      if (!idParam) {
        return res.status(400).json({ error: 'Id is required' })
      }

      const item = await service.getItemById(orgId, BigInt(idParam))

      if (!item) {
        return res.status(404).json({ error: 'Navigation item not found' })
      }

      res.json({ item })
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
      const input = req.body as CreateNavigationItemInput

      const item = await service.createItem(orgId, input)
      res.status(201).json({ item })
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
      const idParam = requireId(req)
      if (!idParam) {
        return res.status(400).json({ error: 'Id is required' })
      }

      const input = req.body as UpdateNavigationItemInput
      const item = await service.updateItem(orgId, BigInt(idParam), input)
      res.json({ item })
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
      const idParam = requireId(req)
      if (!idParam) {
        return res.status(400).json({ error: 'Id is required' })
      }

      const success = await service.deleteItem(orgId, BigInt(idParam))
      res.json({ success })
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
      const idParam = requireId(req)
      if (!idParam) {
        return res.status(400).json({ error: 'Id is required' })
      }

      const item = await service.duplicateItem(orgId, BigInt(idParam))
      res.status(201).json({ item })
    } catch (err) {
      next(err)
    }
  },
)

router.post(
  '/:id/toggle-visibility',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const service = getService()
      const orgId = requireOrgId(req)
      const idParam = requireId(req)
      if (!idParam) {
        return res.status(400).json({ error: 'Id is required' })
      }

      const item = await service.toggleVisibility(orgId, BigInt(idParam))
      res.json({ item })
    } catch (err) {
      next(err)
    }
  },
)

export default router
