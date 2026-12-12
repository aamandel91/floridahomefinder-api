/**
 * Canonical Florida county names (67). Used to filter Repliers area aggregates
 * and to normalize St./Saint spelling variants.
 */
export declare const FLORIDA_COUNTIES: readonly string[];
/** Lowercase, strip "county", punctuation, normalize St/Saint. */
export declare function normalizeCounty(name: string): string;
/** Map a raw name to the canonical FL county, or null if not Florida. */
export declare function toCanonicalFloridaCounty(name: string): string | null;
//# sourceMappingURL=floridaCounties.d.ts.map