type PublishedClubLean = {
    name: string;
    slug: string;
    status: string;
    boundary?: unknown;
    excludeBoundary?: unknown;
    repliersFilters?: {
        neighborhood?: string[];
        map?: unknown;
    } | null;
    orderIndex?: number;
};
/**
 * Resolve a published club for public routes and stats.
 *
 * Handles duplicate marketing slugs (e.g. `mirasol` vs `mirasol-country-club`)
 * by preferring an exact published match, then a single published slug that
 * extends the requested slug, then a unique name-prefix match among published clubs.
 */
export declare function findPublishedClubBySlug(rawSlug: string): Promise<PublishedClubLean | null>;
export {};
//# sourceMappingURL=findPublishedClubBySlug.d.ts.map