import { Router, Request, Response, NextFunction } from 'express'
import { maybeClientId } from '../lib/utils.js'
import {
  deleteEstimateSchema,
  estimateGetSchema,
  estimatePatchSchema,
  estimatePropertyDetailsSchema,
  estimatesByClientIdGetSchema,
} from '../validate/estimate.js'
import { UserRole } from '../constants.js'
import { requireAuth, optionalAuth } from '../middleware/auth.js'
import { estimateService } from '../services/instances.js'
import { estimateHomeValue, homeValueErrorFor } from '../services/homeValueEstimate.js'

const router = Router()

async function assertOwnership(req: Request, res: Response, next: NextFunction) {
  try {
    const isOwnEstimate = await estimateService.checkOwnership({
      estimateId: +req.params.estimateId,
      userId: Number(req.user!.sub),
      userRole: UserRole.User,
    })
    if (!isOwnEstimate) {
      return res.status(403).json({ message: 'You are not allowed to access this estimate' })
    }
    next()
  } catch (err) {
    next(err)
  }
}

/**
 * POST /api/estimate
 *
 * Accepts the same body shape as before (address + details + optional lat/long).
 * Uses our CMA engine (recently-sold comparable properties) instead of the
 * Repliers Estimates add-on which requires a paid subscription.
 */
router.post('/', optionalAuth, async (req, res, next) => {
  try {
    res.json(await estimateHomeValue(req.body))
  } catch (err: unknown) {
    const known = homeValueErrorFor(err)
    if (known) {
      // GEOCODE_FAILED and BAD_REQUEST answered without a code, as before.
      const withCode = known.code !== 'GEOCODE_FAILED' && known.code !== 'BAD_REQUEST'
      return res.status(known.status).json(withCode ? { code: known.code, message: known.message } : { message: known.message })
    }
    next(err)
  }
})

router.patch(
  '/:estimateId',
  requireAuth,
  assertOwnership,
  async (req, res, next) => {
    try {
      const { error, value } = estimatePatchSchema.validate({
        ...req.body,
        estimateId: req.params.estimateId,
        clientId: maybeClientId(req.user?.sub),
      })
      if (error) {
        return res.status(400).json({ message: error.message })
      }
      res.json(await estimateService.patch(value))
    } catch (err) {
      next(err)
    }
  },
)

router.get('/', optionalAuth, async (req, res, next) => {
  try {
    const { error, value } = estimateGetSchema.validate({
      ...req.query,
      clientId: maybeClientId(req.user?.sub),
    })
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    res.json(await estimateService.get(value))
  } catch (err) {
    next(err)
  }
})

router.get('/my', requireAuth, async (req, res, next) => {
  try {
    const { error, value } = estimatesByClientIdGetSchema.validate({
      clientId: req.user!.sub,
    })
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    res.json(await estimateService.getByClientId(value))
  } catch (err) {
    next(err)
  }
})

router.delete(
  '/:estimateId',
  requireAuth,
  assertOwnership,
  async (req, res, next) => {
    try {
      const { error, value } = deleteEstimateSchema.validate({
        estimateId: req.params.estimateId,
      })
      if (error) {
        return res.status(400).json({ message: error.message })
      }
      const result = await estimateService.delete(value)
      if (!result) {
        return res.status(404).json({ message: 'Not found' })
      }
      res.json(result)
    } catch (err) {
      next(err)
    }
  },
)

router.get('/property_details', optionalAuth, async (req, res, next) => {
  try {
    const { error, value } = estimatePropertyDetailsSchema.validate({
      ...req.query,
      clientId: req.user?.sub ? maybeClientId(req.user.sub) : undefined,
    })
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    res.json(await estimateService.propertyDetails(value))
  } catch (err) {
    next(err)
  }
})

export default router
