export type SchoolLevel = 'elementary' | 'middle' | 'high';
export type SchoolLevelFilter = SchoolLevel | 'any';
export interface School {
    name: string;
    rating?: number;
    level?: SchoolLevel;
    distanceKm?: number;
    assigned?: boolean;
}
export interface BestSchools {
    elementary?: School;
    middle?: School;
    high?: School;
}
export default class SchoolsLookupService {
    private static cache;
    private static regionalSchools;
    private static regionalCacheAge;
    private static readonly REGIONAL_TTL_MS;
    private static refreshingRegional;
    constructor(_repliers?: unknown);
    static _resetCache(): void;
    static _cacheSize(): number;
    private fetchLiveByLocations;
    private parseLocations;
    /**
     * Returns qualifying schools from the regional cache (may be empty on first
     * call until background warm finishes).
     */
    getQualifyingCenters(minRating: number, level: 'elementary' | 'middle' | 'high' | 'any', maxRating?: number): Promise<Array<{
        lat: number;
        lng: number;
        radiusKm: number;
    }>>;
    /**
     * Kick off background population of the regional cache. Call on startup.
     * Non-blocking — searches fall back to windowed search until warm.
     */
    warmRegionalCache(): void;
    private _populateRegionalCache;
    getSchoolsAt(lat: number, lng: number): Promise<School[]>;
    getBestSchoolsAt(lat: number, lng: number): Promise<BestSchools>;
    passesSchoolFilter(lat: number, lng: number, opts: {
        rating: number;
        maxRating?: number;
        level: SchoolLevelFilter;
    }): Promise<{
        passes: boolean;
        bestSchool?: School;
        bestRating?: number;
        allBest: BestSchools;
    }>;
}
//# sourceMappingURL=schoolsLookup.d.ts.map