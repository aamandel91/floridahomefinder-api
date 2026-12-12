import { ClubsRepository } from '../repository/clubs.js';
import { CitiesRepository } from '../repository/areas.js';
import { ClubWritesService, type ClubWriteMeta } from './clubWrites.js';
import type { Club, ClubFilters, CreateClubInput, UpdateClubInput } from '../types/club.js';
export declare class ClubsService {
    private repo;
    private citiesRepo;
    private writes;
    constructor(repo: ClubsRepository, citiesRepo: CitiesRepository);
    createClub(input: CreateClubInput, meta?: ClubWriteMeta): Promise<Club>;
    updateClub(id: string, input: UpdateClubInput, meta?: ClubWriteMeta): Promise<Club>;
    deleteClub(id: string): Promise<void>;
    getClubById(id: string): Promise<Club>;
    /**
     * Resolve a club by slug, optionally scoped to a city slug so that
     * /{city}/{club} cannot resolve a club from another city.
     */
    getClubBySlug(slug: string, citySlug?: string): Promise<Club>;
    getClubs(filters?: ClubFilters): Promise<{
        clubs: Club[];
        total: number;
    }>;
    getMatchingClub(opts: {
        neighborhood?: string;
        city?: string;
        lat?: number;
        lng?: number;
    }): Promise<Club | null>;
    getWrites(): ClubWritesService;
}
//# sourceMappingURL=clubs.d.ts.map