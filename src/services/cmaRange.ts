/**
 * Estimate low/high band from scored comps.
 *
 * Size-normalizes to subject sqft when possible, uses IQR of the top comps,
 * and caps half-width by confidence (±3% floor → ±4–12% ceiling).
 */

/** Linear-interpolated percentile for a sorted ascending array. */
export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  if (sorted.length === 1) return sorted[0]!
  const clamped = Math.min(1, Math.max(0, p))
  const idx = (sorted.length - 1) * clamped
  const lo = Math.floor(idx)
  const hi = Math.ceil(idx)
  if (lo === hi) return sorted[lo]!
  return sorted[lo]! * (hi - idx) + sorted[hi]! * (idx - lo)
}

/**
 * Build a low/high band around the point estimate.
 *
 * Prior CMA approach used raw sold-price p10/p90 across up to 20 comps and
 * always took the wider of that vs ±8%. Raw prices embed size differences
 * (±20% living area), so the band was often 15–30%+ even when PPSF was tight.
 */
export function buildEstimateRange(
  estimatedValue: number,
  scored: Array<{ soldPrice: number; sqft?: number; score: number }>,
  subjectSqft: number | undefined,
  confidence: number,
): { low: number; high: number; halfWidthPct: number } {
  if (!estimatedValue || estimatedValue <= 0 || scored.length === 0) {
    return {
      low: estimatedValue,
      high: estimatedValue,
      halfWidthPct: 0,
    }
  }

  // Top comps drive the band — long-tail scores inflate raw variance.
  const forRange = scored.slice(0, Math.min(8, scored.length))

  const implied = forRange
    .map(({ soldPrice, sqft }) => {
      if (subjectSqft && subjectSqft > 0 && sqft && sqft > 0) {
        return (soldPrice / sqft) * subjectSqft
      }
      return soldPrice
    })
    .sort((a, b) => a - b)

  const q1 = percentile(implied, 0.25)
  const q3 = percentile(implied, 0.75)
  const iqrHalf = (q3 - q1) / 2
  const dispersionPct = iqrHalf > 0 ? iqrHalf / estimatedValue : 0

  // Confidence 95 → ±4% ceiling, 35 → ±12% ceiling
  const confNorm = Math.min(1, Math.max(0, (confidence - 35) / 60))
  const maxHalfPct = 0.12 - confNorm * 0.08
  const halfWidthPct = Math.min(Math.max(dispersionPct, 0.03), maxHalfPct)

  return {
    low: Math.round(estimatedValue * (1 - halfWidthPct)),
    high: Math.round(estimatedValue * (1 + halfWidthPct)),
    halfWidthPct,
  }
}
