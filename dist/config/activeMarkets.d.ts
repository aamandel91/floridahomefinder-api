/**
 * BACKEND MARKET CONFIG — mirrors active markets from
 * src/configs/defaults/page-generation.ts (frontend).
 *
 * Mirrored here because the backend can't import from the Next.js source tree
 * (separate tsconfig, separate build), matching the pattern used by
 * backend/src/config/tenant.config.ts. Only the *active* market entries are
 * mirrored — inactive markets (Naples, Tampa, Orlando, etc.) are intentionally
 * omitted so that AI-suggested tags can never name a county/city we don't yet
 * serve.
 *
 * To add or remove a market here, do it in lockstep with page-generation.ts
 * `markets[].active`.
 */
export interface CityEntry {
    name: string;
    county: string;
    lat?: number;
    lng?: number;
}
/** Active counties (Florida only, as of 2026-05). */
export declare const activeCounties: string[];
/** Active cities, flat list keyed by county. Names and coords match page-generation.ts. */
export declare const activeCities: CityEntry[];
/**
 * Curated neighborhoods (sub-city locales). Empty for now — the frontend
 * page-generation system does not yet enumerate neighborhoods. Some city
 * entries like 'Brickell', 'Wynwood', 'Coconut Grove' are technically Miami
 * neighborhoods but live in activeCities for SEO page-generation reasons; we
 * don't double-count them here.
 */
export declare const activeNeighborhoods: string[];
/** Lowercased URL-safe slug. Mirrors slugify in RelatedBlogPostsService. */
export declare function slugify(value: string): string;
//# sourceMappingURL=activeMarkets.d.ts.map