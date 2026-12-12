/**
 * Subtype definitions mirrored from frontend/src/configs/defaults/page-generation.ts.
 *
 * The backend can't import from the Next.js source tree, so these are maintained
 * in sync manually. Each entry must exactly match the frontend config so that
 * Repliers filter params produce the same counts on both sides.
 */
export interface SubTypeConfig {
    slug: string;
    label: string;
    filterType: 'residential' | 'condo' | 'rental' | 'land';
    style?: string | string[];
    minPrice?: number;
    waterfront?: string;
    swimmingPool?: string[];
    search?: string;
    minLotSizeSqft?: number;
    lastStatus?: string;
}
/**
 * Build Repliers search query params from a subtype config.
 * Mirrors buildSubTypeFilters() in frontend/src/services/pageGeneration.ts.
 *
 * Exception A: never filter condo/residential by MLS class — Florida MLS labels
 * many HOA SFH as class "Condo". Use details.style (+ type=sale) instead.
 */
export declare function buildSubTypeFilters(subType: SubTypeConfig): Record<string, unknown>;
/**
 * All subtype definitions — kept in sync with the frontend.
 * Pre-calculated counts for each of these are stored in City.subTypeCounts.
 */
export declare const allSubTypes: SubTypeConfig[];
//# sourceMappingURL=subTypes.d.ts.map