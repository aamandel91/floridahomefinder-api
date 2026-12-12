/**
 * County names are stored with and without periods ("St. Lucie" vs "St Lucie").
 * Search-area settings and city records must still match.
 * Delegates to normalizeCounty (also strips "county" / Saint variants).
 */
export declare function normaliseCountyName(name: string): string;
/** True when `county` is one of the selected counties, ignoring punctuation. */
export declare function countyIsSelected(county: string, selected: readonly string[]): boolean;
//# sourceMappingURL=countyName.d.ts.map