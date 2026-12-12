import { ClubsRepository } from '../repository/clubs.js';
import { CitiesRepository } from '../repository/areas.js';
import type { City, CityFilters, CreateCityInput, UpdateCityInput } from '../types/area.js';
export declare class CitiesService {
    private repo;
    private clubsRepo?;
    constructor(repo: CitiesRepository, clubsRepo?: ClubsRepository);
    createCity(input: CreateCityInput): Promise<City>;
    updateCity(id: string, input: UpdateCityInput): Promise<City>;
    deleteCity(id: string): Promise<void>;
    getCityById(id: string): Promise<City>;
    getCityBySlug(slug: string): Promise<City>;
    getCities(filters?: CityFilters): Promise<{
        cities: City[];
        total: number;
    }>;
}
/** Legacy alias so existing imports keep working. */
export { CitiesService as AreasService };
//# sourceMappingURL=areas.d.ts.map