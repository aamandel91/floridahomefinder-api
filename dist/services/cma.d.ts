/**
 * Comparative Market Analysis (CMA) engine.
 *
 * Comp selection (Ruuster-style defaults):
 *  1. Same property type / style family, sale only (never lease), timeshares excluded
 *  2. Default 0.75 mi, sold last 6 months, living area ±20%
 *  3. Score by distance, size, age, beds/baths; keep top maxComps
 *  4. If below minComps, widen radius → sold window → living-area band
 *
 * Valuation stays weighted sold comps (no dollar adjustments in this phase).
 * Range is size-normalized IQR of top comps, capped by confidence (±3–12%).
 */
import { buildEstimateRange } from './cmaRange.js';
export { buildEstimateRange };
export interface CmaAddress {
    /** Full free-text address — used when individual fields are not parsed */
    fullText?: string;
    streetNumber?: string;
    streetName?: string;
    streetSuffix?: string;
    unitNumber?: string;
    city?: string;
    zip?: string;
    state?: string;
}
export interface CmaDetails {
    propertyType?: string;
    numBedrooms?: number;
    numBathrooms?: number;
    sqft?: number;
    yearBuilt?: number;
    swimmingPool?: string;
}
export interface CmaSearchOptions {
    /** Starting search radius in miles (default 0.75). */
    radiusMiles?: number;
    /** Sold-within window in months (default 6). */
    soldMonths?: number;
    /** Living-area band as a fraction, e.g. 0.20 = ±20% (default 0.20). */
    livingAreaPct?: number;
    /**
     * When true, annotate each returned comp with public-record sqft/year and
     * mismatch flags (admin / MCP). Off by default — avoids N upstream calls on
     * every consumer estimate.
     */
    publicRecordSanity?: boolean;
    /** Minimum distinct comps before widening stops helping (default 3). */
    minComps?: number;
    /** Max comps returned in the public comparables list (default 6). */
    maxComps?: number;
    /** When true, widen radius / sold window / size band if sparse (default true). */
    autoWiden?: boolean;
}
export interface CmaInput {
    address: CmaAddress;
    details: CmaDetails;
    lat?: number;
    long?: number;
    options?: CmaSearchOptions;
}
/** Public comparable returned to API / email / results UI (top scored sales). */
export interface CmaComparable {
    mlsNumber?: string;
    address: string;
    soldPrice: number;
    beds?: number;
    baths?: number;
    sqft?: number;
    yearBuilt?: number;
    soldDate?: string;
    distanceMi?: number;
    photoUrl?: string;
    score: number;
    lat?: number;
    long?: number;
    /** Present when `options.publicRecordSanity` was requested. */
    publicRecordSanity?: {
        recordSqft: number | null;
        recordYearBuilt: number | null;
        sqftMismatch: boolean;
        yearMismatch: boolean;
        flags: string[];
    };
}
export interface CmaSearchMeta {
    radiusMiles: number;
    soldMonths: number;
    livingAreaPct: number;
    widened: string[];
    minComps: number;
    maxComps: number;
}
export interface CmaResult {
    value: number;
    low: number;
    high: number;
    confidence: number;
    comparablesUsed: number;
    pricePerSqft?: number;
    comparables: CmaComparable[];
    /** Resolved subject coords (useful for subscriptions). */
    lat?: number;
    long?: number;
    search: CmaSearchMeta;
}
/**
 * Map subject propertyType / style labels to Repliers `style` values.
 * Mirrors families in config/subTypes.ts (sale subtypes only).
 */
export declare function stylesForPropertyType(propertyType?: string): string[] | undefined;
export declare function runCma(input: CmaInput): Promise<CmaResult>;
//# sourceMappingURL=cma.d.ts.map