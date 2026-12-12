/**
 * raw.MainLevelBedrooms=gte:1, raw.StoriesTotal=gte:N, raw.EntryLevel=gte:N,
 * raw.BathroomsFull=gte:N, and raw.FinancingTerms all return 0 listings.
 * Numeric minimums exclude 0..N-1 and null. Financing is raw.ListingTerms
 * (VA is the token VaLoan).
 * minBathroomsFull is ignored (unfiltered count). minBaths counts total
 * bathrooms, so a 2 full + 1 half home matches minBaths=3.
 * Boards 175+177:
 *   StoriesTotal gte:3 → 0 · not:0+not:1+not:2+not:null → 23,633 (Oct 9 2026)
 *   EntryLevel   gte:3 → 0 · same exclusions → 24,309
 *   BathroomsFull gte:3 → 0 · not:0+not:1+not:2+not:null filters full baths (Oct 15 2026)
 */
/** True when the request asks for accepted financing. The pin index does not store ListingTerms. */
export declare const hasFinancingFilter: (params: Record<string, unknown>) => boolean;
export declare const rewriteZeroResultRawFilters: <T extends Record<string, unknown>>(params: T) => T;
//# sourceMappingURL=zeroResultRawFilters.d.ts.map