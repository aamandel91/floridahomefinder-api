import { ApiError } from '../lib/errors.js';
export class CitiesService {
    repo;
    clubsRepo;
    constructor(repo, clubsRepo) {
        this.repo = repo;
        this.clubsRepo = clubsRepo;
    }
    async createCity(input) {
        if (!input.name?.trim()) {
            throw new ApiError('Name is required', { status: 400 });
        }
        return this.repo.createCity(input);
    }
    async updateCity(id, input) {
        const city = await this.repo.updateCity(id, input);
        if (!city)
            throw new ApiError('City not found', { status: 404 });
        return city;
    }
    async deleteCity(id) {
        const deleted = await this.repo.deleteCity(id);
        if (!deleted)
            throw new ApiError('City not found', { status: 404 });
        // Clubs belong to the city — remove them so no club is orphaned.
        await this.clubsRepo?.deleteClubsByCityId(id);
    }
    async getCityById(id) {
        const city = await this.repo.getCityById(id);
        if (!city)
            throw new ApiError('City not found', { status: 404 });
        return city;
    }
    async getCityBySlug(slug) {
        const city = await this.repo.getCityBySlug(slug);
        if (!city)
            throw new ApiError('City not found', { status: 404 });
        return city;
    }
    async getCities(filters = {}) {
        return this.repo.getCities(filters);
    }
}
/** Legacy alias so existing imports keep working. */
export { CitiesService as AreasService };
//# sourceMappingURL=areas.js.map