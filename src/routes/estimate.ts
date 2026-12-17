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
import { CMA_BOARD_IDS, runCma, stylesForPropertyType } from '../services/cma.js'
import { valueConfidence } from '../services/cmaRange.js'
import { applyListPrice, blendEstimate, lookupActiveListPrice, lookupLastSale } from '../services/estimateBlend.js'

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
    const body = req.body as {
      /** Plain-text full address — used when individual fields are not available */
      fullAddress?: string
      address?: {
        city?: string
        streetName?: string
        streetNumber?: string
        streetSuffix?: string
        unitNumber?: string
        zip?: string
        state?: string
      }
      details?: {
        propertyType?: string
        numBedrooms?: number
        numBathrooms?: number
        sqft?: number
        yearBuilt?: number
        swimmingPool?: string
        seniorCommunity?: boolean
        lotSqft?: number
        garageSpaces?: number
      }
      /** Owner's answer: dated | average | updated | renovated. */
      condition?: string
      lat?: number
      long?: number
    }

    if (!body.fullAddress && !body.address?.city) {
      return res.status(400).json({ message: '"fullAddress" or "address.city" is required' })
    }

    // Prior MLS sale runs alongside the comps search; it never blocks an estimate.
    const lastSalePromise = lookupLastSale({
      streetNumber: body.address?.streetNumber,
      streetName: body.address?.streetName,
      streetSuffix: body.address?.streetSuffix,
      unitNumber: body.address?.unitNumber,
      city: body.address?.city,
      zip: body.address?.zip,
      styles: stylesForPropertyType(body.details?.propertyType),
      boardIds: CMA_BOARD_IDS,
    })

    const listPricePromise = lookupActiveListPrice({
      streetNumber: body.address?.streetNumber,
      streetName: body.address?.streetName,
      unitNumber: body.address?.unitNumber,
      zip: body.address?.zip,
      boardIds: CMA_BOARD_IDS,
    })

    const result = await runCma({
      address: {
        fullText: body.fullAddress,
        streetNumber: body.address?.streetNumber,
        streetName: body.address?.streetName,
        streetSuffix: body.address?.streetSuffix,
        city: body.address?.city,
        zip: body.address?.zip,
        state: body.address?.state,
      },
      details: {
        propertyType: body.details?.propertyType,
        numBedrooms: body.details?.numBedrooms,
        numBathrooms: body.details?.numBathrooms,
        sqft: body.details?.sqft,
        yearBuilt: body.details?.yearBuilt,
        swimmingPool: body.details?.swimmingPool,
        seniorCommunity:
          typeof body.details?.seniorCommunity === 'boolean' ? body.details.seniorCommunity : undefined,
        lotSqft: Number(body.details?.lotSqft) > 0 ? Number(body.details?.lotSqft) : undefined,
        garageSpaces: Number.isFinite(Number(body.details?.garageSpaces)) && body.details?.garageSpaces != null
          ? Number(body.details.garageSpaces)
          : undefined,
      },
      lat: body.lat,
      long: body.long,
    })

    const { label, shown } = valueConfidence(
      result.confidence,
      result.dispersionPct ?? 0,
      result.comparablesUsed,
    )
    if (!shown) {
      // Comps too few or too far apart for an honest online number.
      return res.status(422).json({
        code: 'LOW_CONFIDENCE',
        message: 'Recent sales near this home vary too much for a reliable online estimate.',
      })
    }

    const blended = applyListPrice(blendEstimate({
      compsValue: result.value,
      low: result.low,
      high: result.high,
      label,
      condition: body.condition,
      lastSale: await lastSalePromise,
    }), await listPricePromise)

    res.json({
      // Map to the shape the frontend expects
      estimate: blended.value,
      estimateLow: blended.low,
      estimateHigh: blended.high,
      confidence: result.confidence,
      confidenceLabel: blended.label,
      compsEstimate: result.value,
      condition: body.condition,
      lastSale: blended.lastSale,
      listPrice: blended.listPrice,
      comparablesUsed: result.comparablesUsed,
      pricePerSqft: result.pricePerSqft,
      comparables: result.comparables,
      lat: result.lat,
      long: result.long,
      search: result.search,
    })
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : ''
    if (msg === 'NO_COMPS') {
      return res.status(422).json({ code: 'NO_COMPS', message: 'Not enough comparable sales found for this address.' })
    }
    if (msg === 'COMPS_UNAVAILABLE') {
      return res.status(503).json({ code: 'COMPS_UNAVAILABLE', message: 'Sales data is unavailable right now. Please try again shortly.' })
    }
    if (msg === 'GEOCODE_FAILED') {
      return res.status(422).json({ message: 'Unable to locate this address. Please verify and try again.' })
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
