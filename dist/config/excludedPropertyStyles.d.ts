/**
 * MLS `details.style` / PropertySubType values that must never appear on the
 * public site (search, map, PDP, sitemap, aggregates).
 *
 * Repliers accepts `style=not:X` exclusions (same pattern as raw.StoriesTotal).
 * Keep in sync with frontend `EXCLUDED_PROPERTY_STYLES` in filter-types.ts.
 */
export declare const EXCLUDED_PROPERTY_STYLES: readonly ["Timeshare", "Cabana", "Co-Ownership"];
export type ExcludedPropertyStyle = (typeof EXCLUDED_PROPERTY_STYLES)[number];
export declare function excludedStyleNotParams(): string[];
export declare function isExcludedPropertyStyle(style: unknown): boolean;
/**
 * Merge `not:Timeshare|Cabana|Co-Ownership` into Repliers `style` params and
 * strip any positive requests for those styles.
 */
export declare function applyExcludedPropertyStyles(params: Record<string, unknown>): void;
/**
 * Repliers still returns excluded styles in `details.style` aggregates (and
 * sometimes in listing rows) even when `style=not:` is sent. Drop them here
 * so Timeshare, Cabana, and Co-Ownership never reach the client.
 */
export declare function scrubExcludedPropertyStyles(body: unknown): void;
//# sourceMappingURL=excludedPropertyStyles.d.ts.map