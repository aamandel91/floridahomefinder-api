import type { IKitchenPremium } from '../models/City.js'

/**
 * "What an updated kitchen is worth": single-family homes sold in the last
 * 12 months, kitchen rated Excellent from listing photos vs Average or lower.
 * Room scores only: Repliers re-scores Overall from the one photo left after
 * a sale, so Overall is unreliable on sold listings.
 */
export const KITCHEN_UPDATED = ['excellent'] as const
export const KITCHEN_OTHER = ['average', 'below average', 'poor'] as const
export const KITCHEN_PREMIUM_MIN_SALES = 15

export interface PpsfGroup {
  count?: number
  /** Repliers statistics=med-priceSqft answer: statistics.sqft.medPriceLow */
  medPricePerSqft?: number
}

export function buildKitchenPremium(updated: PpsfGroup, other: PpsfGroup): IKitchenPremium | null {
  const uCount = updated.count ?? 0
  const oCount = other.count ?? 0
  const uPpsf = updated.medPricePerSqft ?? 0
  const oPpsf = other.medPricePerSqft ?? 0
  if (uCount < KITCHEN_PREMIUM_MIN_SALES || oCount < KITCHEN_PREMIUM_MIN_SALES) return null
  if (uPpsf <= 0 || oPpsf <= 0) return null
  return {
    updatedPricePerSqft: Math.round(uPpsf),
    updatedCount: uCount,
    otherPricePerSqft: Math.round(oPpsf),
    otherCount: oCount,
    pctMore: Math.round((uPpsf / oPpsf - 1) * 100),
  }
}

/** Pull count + median $/sq ft out of a Repliers search answer. */
export function ppsfGroupFrom(res: {
  count?: number
  statistics?: { sqft?: { medPriceLow?: number } }
}): PpsfGroup {
  return { count: res.count, medPricePerSqft: res.statistics?.sqft?.medPriceLow }
}
