import { CMA_BOARD_IDS, runCma, stylesForPropertyType } from './cma.js'
import { valueConfidence } from './cmaRange.js'
import { applyListPrice, blendEstimate, lookupActiveListPrice, lookupLastSale } from './estimateBlend.js'

/**
 * The home value engine behind POST /api/estimate and the MCP home_value
 * tool: CMA comps, confidence gate, last-sale + condition blend, and the
 * list-price rule for homes on the market (Andy 2026-12-16).
 */
export class HomeValueError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message)
  }
}

/** Engine error codes (thrown by runCma) as HTTP status, code and message. */
export function homeValueErrorFor(err: unknown): HomeValueError | null {
  if (err instanceof HomeValueError) return err
  const msg = err instanceof Error ? err.message : ''
  if (msg === 'NO_COMPS') return new HomeValueError(422, 'NO_COMPS', 'Not enough comparable sales found for this address.')
  if (msg === 'COMPS_UNAVAILABLE') {
    return new HomeValueError(503, 'COMPS_UNAVAILABLE', 'Sales data is unavailable right now. Please try again shortly.')
  }
  if (msg === 'GEOCODE_FAILED') return new HomeValueError(422, 'GEOCODE_FAILED', 'Unable to locate this address. Please verify and try again.')
  return null
}

export async function estimateHomeValue(input: unknown) {
  const body = input as {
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
    throw new HomeValueError(400, 'BAD_REQUEST', '"fullAddress" or "address.city" is required')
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
    throw new HomeValueError(422, 'LOW_CONFIDENCE', 'Recent sales near this home vary too much for a reliable online estimate.')
  }

  const blended = applyListPrice(blendEstimate({
    compsValue: result.value,
    low: result.low,
    high: result.high,
    label,
    condition: body.condition,
    lastSale: await lastSalePromise,
  }), await listPricePromise)

  return {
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
  }
}
