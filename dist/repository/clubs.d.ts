import type { Club, ClubFilters, CreateClubInput, UpdateClubInput } from '../types/club.js';
export declare class ClubsRepository {
    createClub(input: CreateClubInput): Promise<Club>;
    updateClub(id: string, input: UpdateClubInput): Promise<Club | null>;
    deleteClub(id: string): Promise<boolean>;
    /**
     * Delete every club that belongs to a city. Called when a city is deleted so
     * no club is left pointing at a missing parent.
     */
    deleteClubsByCityId(cityId: string): Promise<void>;
    /** @deprecated Legacy name — use `deleteClubsByCityId`. */
    deleteClubsByAreaId(areaId: string): Promise<void>;
    getClubById(id: string): Promise<Club | null>;
    /**
     * Resolve a club by slug. When `citySlug` is supplied the club must also
     * belong to that city — this is what makes /{city}/{club} unambiguous.
     */
    getClubBySlug(slug: string, citySlug?: string): Promise<Club | null>;
    /** Resolve the city slug for a club using its parent `areaId`. */
    private resolveCitySlug;
    private withCitySlug;
    /**
     * Attach the parent city slug to a batch of clubs using one query.
     * Every list response carries `citySlug` so callers can build the nested
     * /{city}/{club} URL without a per-row lookup.
     */
    private attachCitySlugs;
    getClubs(filters?: ClubFilters): Promise<{
        clubs: Club[];
        total: number;
    }>;
    /**
     * Find the best-matching published club for a given property location.
     * A match is the boundary containing the point, or an exact neighborhood /
     * subdivision-group raw. See `pickMatchingClub`.
     */
    getMatchingClub(opts: {
        neighborhood?: string;
        city?: string;
        lat?: number;
        lng?: number;
    }): Promise<Club | null>;
    /** Exact MLS spellings from admin subdivision groups, keyed by club. */
    private attachSubdivisionRaws;
    private format;
}
//# sourceMappingURL=clubs.d.ts.map