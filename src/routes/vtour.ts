import { Router, Request, Response, NextFunction } from 'express'
import {
  vtourCreateSchema,
  vtourRemoveSchema,
  vtourSlugSchema,
  vtourUpdateSchema,
} from '../validate/vtour.js'
import { requireAuth } from '../middleware/auth.js'
import { vtourService } from '../services/instances.js'

const router = Router()

async function loadVtour(req: Request, res: Response, next: NextFunction) {
  try {
    const { error, value } = vtourSlugSchema.validate({ slug: req.params.slug })
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    const vtour = await vtourService.getOne(value.slug)
    if (!vtour) {
      return res.status(404).json({ message: 'Not Found' })
    }
    ;(req as Request & { vtour?: typeof vtour }).vtour = vtour
    next()
  } catch (err) {
    next(err)
  }
}

router.post(
  '/',
  requireAuth,
  async (req, res, next) => {
    try {
      const { error, value } = vtourCreateSchema.validate({
        ...req.body,
        owner_id: req.user!.sub,
      })
      if (error) {
        return res.status(400).json({ message: error.message })
      }
      const result = await vtourService.create(value)
      res.status(201).json({ result })
    } catch (err) {
      next(err)
    }
  },
)

router.delete(
  '/:slug',
  requireAuth,
  loadVtour,
  async (req, res, next) => {
    try {
      const vtour = (req as Request & { vtour?: { owner_id?: number } }).vtour!
      const { error, value } = vtourRemoveSchema.validate({
        user_id: req.user!.sub,
        role: req.user!.role,
        owner_id: vtour.owner_id,
        id: req.params.slug,
      })
      if (error) {
        return res.status(400).json({ message: error.message })
      }
      const result = await vtourService.remove(value.id)
      res.json({ result })
    } catch (err) {
      next(err)
    }
  },
)

router.put(
  '/:slug',
  requireAuth,
  loadVtour,
  async (req, res, next) => {
    try {
      const vtour = (req as Request & { vtour?: { owner_id?: number } }).vtour!
      const { error, value } = vtourUpdateSchema.validate({
        ...req.body,
        id: req.params.slug,
        user_id: req.user!.sub,
        role: req.user!.role,
        owner_id: vtour.owner_id,
      })
      if (error) {
        return res.status(400).json({ message: error.message })
      }
      const result = await vtourService.update(value)
      res.json({ result })
    } catch (err) {
      next(err)
    }
  },
)

router.get('/:slug', requireAuth, loadVtour, (req, res) => {
  res.json((req as Request & { vtour?: unknown }).vtour)
})

export default router
