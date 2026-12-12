/**
 * Estimate low/high band from scored comps.
 *
 * Size-normalizes to subject sqft when possible, uses IQR of the top comps,
 * and caps half-width by confidence (±3% floor → ±4–12% ceiling).
 */
/** Linear-interpolated percentile for a sorted ascending array. */
export declare function percentile(sorted: number[], p: number): number;
/**
 * Build a low/high band around the point estimate.
 *
 * Prior CMA approach used raw sold-price p10/p90 across up to 20 comps and
 * always took the wider of that vs ±8%. Raw prices embed size differences
 * (±20% living area), so the band was often 15–30%+ even when PPSF was tight.
 */
export declare function buildEstimateRange(estimatedValue: number, scored: Array<{
    soldPrice: number;
    sqft?: number;
    score: number;
}>, subjectSqft: number | undefined, confidence: number): {
    low: number;
    high: number;
    halfWidthPct: number;
};
//# sourceMappingURL=cmaRange.d.ts.map