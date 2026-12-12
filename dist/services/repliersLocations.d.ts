export interface CityLocation {
    id: number;
    name: string;
    county: string;
}
export interface ZipLocation {
    id: number;
    zip: string;
    city: string;
    county: string;
}
export interface NeighborhoodLocation {
    id: number;
    name: string;
    city: string;
    county: string;
    /** Active listing count from Repliers aggregates — used to prioritise generation. */
    activeCount: number;
}
export declare class RepliersLocationsService {
    private cache;
    private readonly cacheTtlMs;
    get repliersHeaders(): Record<string, string>;
    /** Immediately evict the in-memory cache (call after search-area config changes). */
    clearCache(): void;
    /**
     * Build URLSearchParams containing only the geographic constraints for the
     * configured search area (counties + polygon, or bounds fallback).
     * Exposed so other routes can include the same constraints in their own requests.
     */
    buildGeoParams(): Promise<URLSearchParams>;
    /**
     * One Repliers aggregates request scoped to the configured search area.
     * Counties (area=) and polygon (map=) are applied together — Repliers ANDs them.
     * Falls back to a bounding-box map= only when neither is configured.
     */
    private fetchAggregates;
    getCities(): Promise<CityLocation[]>;
    getCitiesByIds(ids: number[]): Promise<CityLocation[]>;
    /**
     * County names + active listing counts from Repliers, scoped to the given
     * board IDs. Used by the search-area admin page.
     */
    getCounties(boardIds: number[]): Promise<{
        name: string;
        count: number;
    }[]>;
    getZipCodes(): Promise<ZipLocation[]>;
    getZipCodesByIds(ids: number[]): Promise<ZipLocation[]>;
    /**
     * One Repliers aggregates request for neighborhoods, scoped to the configured
     * search area (counties + polygon) and optionally a specific city.
     *
     * Junk MLS values (plat descriptions, parcels, rare entries) are filtered out.
     */
    getNeighborhoods(cityFilter?: string): Promise<NeighborhoodLocation[]>;
    getNeighborhoodsByIds(ids: number[], cityFilter?: string): Promise<NeighborhoodLocation[]>;
}
export default RepliersLocationsService;
//# sourceMappingURL=repliersLocations.d.ts.map