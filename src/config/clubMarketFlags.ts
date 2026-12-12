/**
 * When false, /api/stats/club omits MOI, marketCondition, and supply copy.
 * Matches frontend NEXT_PUBLIC_CLUB_SHOW_SUPPLY_METRICS (default: show).
 */
import type { CountyStatsResult } from '../services/stats.js'
import { buildMarketInterpretation } from '../services/stats.js'

export const CLUB_SHOW_SUPPLY_METRICS = process.env.CLUB_SHOW_SUPPLY_METRICS !== 'false'

const EMPTY_METRIC = {
  current: null,
  prior: null,
  pctChange: null,
  direction: null,
} as const

/** Strip supply fields from a club stats payload (cached or live). */
export function applyClubSupplyVisibility(result: CountyStatsResult): void {
  if (CLUB_SHOW_SUPPLY_METRICS) return

  result.monthsOfInventory = { ...result.monthsOfInventory, ...EMPTY_METRIC }
  result.absorptionRate = { ...result.absorptionRate, ...EMPTY_METRIC }
  result.marketCondition = null
  result.interpretation = buildMarketInterpretation(result.county, result, {
    paceMonths: 12,
    omitSupplyNarrative: true,
  })
}