/**
 * Repliers `med-priceSqft` → statistics.sqft.medPriceLow.
 * `statistics.priceSqft` is not populated for this statistic.
 */
export function readMedPriceSqft(statistics: unknown): number | null {
  const value = (statistics as { sqft?: { medPriceLow?: unknown } } | null)?.sqft?.medPriceLow
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  if (!Number.isFinite(n)) return null
  return n
}

/** Monthly bucket from `med-priceSqft,grp-mth` → statistics.sqft.mth[YYYY-MM].medPriceLow. */
export function readMonthlyMedPriceSqft(statistics: unknown, month: string): number | null {
  const bucket = (
    statistics as { sqft?: { mth?: Record<string, { medPriceLow?: unknown }> } } | null
  )?.sqft?.mth?.[month]
  const value = bucket?.medPriceLow
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN
  if (!Number.isFinite(n)) return null
  return n
}
