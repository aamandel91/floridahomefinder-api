/**
 * Repliers `med-priceSqft` → statistics.sqft.medPriceLow.
 * `statistics.priceSqft` is not populated for this statistic.
 */
export declare function readMedPriceSqft(statistics: unknown): number | null;
/** Monthly bucket from `med-priceSqft,grp-mth` → statistics.sqft.mth[YYYY-MM].medPriceLow. */
export declare function readMonthlyMedPriceSqft(statistics: unknown, month: string): number | null;
//# sourceMappingURL=statsPriceSqft.d.ts.map