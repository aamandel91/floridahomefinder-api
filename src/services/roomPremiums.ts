import type { IRoomPremium } from '../models/City.js'

/**
 * "What an updated kitchen / bathroom is worth": single-family homes sold in
 * the last 12 months, room rated Excellent from listing photos vs Average or
 * lower, compared within size bands so bigger homes (lower $/sq ft) don't
 * skew it. Room scores only: Repliers re-scores Overall from the one photo
 * left after a sale, so Overall is unreliable on sold listings.
 */
export const ROOM_UPDATED = ['excellent'] as const
export const ROOM_OTHER = ['average', 'below average', 'poor'] as const
export const ROOM_PREMIUM_ROOMS = [
  { room: 'kitchen', param: 'kitchenQuality' },
  { room: 'bathroom', param: 'bathroomQuality' },
] as const
export type PremiumRoom = (typeof ROOM_PREMIUM_ROOMS)[number]['room']

/** [minSqft, maxSqft]; 0 = open end. */
export const SQFT_BANDS: ReadonlyArray<readonly [number, number]> = [
  [0, 1499],
  [1500, 2199],
  [2200, 2999],
  [3000, 0],
]
/** Rated sales per group across the compared bands. */
export const ROOM_PREMIUM_MIN_SALES = 15
/** Rated sales per group for a size band to be compared. */
export const ROOM_PREMIUM_MIN_BAND_SALES = 5

export interface PpsfGroup {
  count?: number
  /** Repliers statistics=med-priceSqft answer: statistics.sqft.medPriceLow */
  medPricePerSqft?: number
}

export interface BandPair {
  updated: PpsfGroup
  other: PpsfGroup
}

/** Size-matched premium: band gaps averaged, weighted by the smaller group. */
export function buildRoomPremium(bands: BandPair[]): IRoomPremium | null {
  let num = 0
  let den = 0
  let updatedCount = 0
  let otherCount = 0
  for (const { updated, other } of bands) {
    const u = updated.count ?? 0
    const o = other.count ?? 0
    const uPpsf = updated.medPricePerSqft ?? 0
    const oPpsf = other.medPricePerSqft ?? 0
    if (u < ROOM_PREMIUM_MIN_BAND_SALES || o < ROOM_PREMIUM_MIN_BAND_SALES) continue
    if (uPpsf <= 0 || oPpsf <= 0) continue
    const w = Math.min(u, o)
    num += w * (uPpsf / oPpsf - 1)
    den += w
    updatedCount += u
    otherCount += o
  }
  if (!den || updatedCount < ROOM_PREMIUM_MIN_SALES || otherCount < ROOM_PREMIUM_MIN_SALES) return null
  return { pctMore: Math.round((num / den) * 100), updatedCount, otherCount }
}

/** Pull count + median $/sq ft out of a Repliers search answer. */
export function ppsfGroupFrom(res: {
  count?: number
  statistics?: { sqft?: { medPriceLow?: number } }
}): PpsfGroup {
  return { count: res.count, medPricePerSqft: res.statistics?.sqft?.medPriceLow }
}
