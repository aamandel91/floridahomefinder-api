import { ApiError } from '../lib/errors.js';
import { ClubWritesService } from './clubWrites.js';
const DEFAULT_ADMIN_META = { actor: 'admin', source: 'admin' };
export class ClubsService {
    repo;
    citiesRepo;
    writes;
    constructor(repo, citiesRepo) {
        this.repo = repo;
        this.citiesRepo = citiesRepo;
        this.writes = new ClubWritesService(repo);
    }
    async createClub(input, meta = DEFAULT_ADMIN_META) {
        if (!input.name?.trim()) {
            throw new ApiError('Name is required', { status: 400 });
        }
        if (!input.areaId) {
            throw new ApiError('cityId is required', { status: 400 });
        }
        const city = await this.citiesRepo.getCityById(input.areaId);
        if (!city)
            throw new ApiError('City not found', { status: 404 });
        return this.writes.createClub(input, meta);
    }
    async updateClub(id, input, meta = DEFAULT_ADMIN_META) {
        if (input.areaId) {
            const city = await this.citiesRepo.getCityById(input.areaId);
            if (!city)
                throw new ApiError('City not found', { status: 404 });
        }
        const club = await this.writes.updateClub(id, input, meta);
        if (!club)
            throw new ApiError('Club not found', { status: 404 });
        return club;
    }
    async deleteClub(id) {
        const deleted = await this.repo.deleteClub(id);
        if (!deleted)
            throw new ApiError('Club not found', { status: 404 });
    }
    async getClubById(id) {
        const club = await this.repo.getClubById(id);
        if (!club)
            throw new ApiError('Club not found', { status: 404 });
        return club;
    }
    /**
     * Resolve a club by slug, optionally scoped to a city slug so that
     * /{city}/{club} cannot resolve a club from another city.
     */
    async getClubBySlug(slug, citySlug) {
        const club = await this.repo.getClubBySlug(slug, citySlug);
        if (!club)
            throw new ApiError('Club not found', { status: 404 });
        return club;
    }
    async getClubs(filters = {}) {
        return this.repo.getClubs(filters);
    }
    async getMatchingClub(opts) {
        return this.repo.getMatchingClub(opts);
    }
    getWrites() {
        return this.writes;
    }
}
//# sourceMappingURL=clubs.js.map