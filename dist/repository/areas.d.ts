import type { City, CityFilters, CreateCityInput, UpdateCityInput } from '../types/area.js';
/**
 * Repository for the admin-managed City (legacy "Area") documents.
 *
 * `AreasRepository` is kept as an alias so existing imports keep working —
 * both point at the same collection.
 */
export declare class CitiesRepository {
    createCity(input: CreateCityInput): Promise<City>;
    updateCity(id: string, input: UpdateCityInput): Promise<City | null>;
    deleteCity(id: string): Promise<boolean>;
    getCityById(id: string): Promise<City | null>;
    getCityBySlug(slug: string): Promise<City | null>;
    /**
     * List cities.
     *
     * `withContentOnly` applies the parent-page gate: published **and** at least
     * one rich field filled in. When the gate would return nothing (a fresh
     * environment or a tenant that has not authored anything yet) the caller
     * gets the full published list instead, so the home page is never empty.
     */
    getCities(filters?: CityFilters): Promise<{
        cities: City[];
        total: number;
    }>;
    private format;
}
/** Legacy alias — same collection, same behaviour. */
export { CitiesRepository as AreasRepository };
//# sourceMappingURL=areas.d.ts.map