import GoogleService from './google.js';
export interface UnifiedSearchResult {
    type: 'area' | 'club' | 'address' | 'city';
    label: string;
    sublabel?: string;
    slug?: string;
    lat: number;
    lng: number;
    zoom: number;
}
export default class UnifiedSearchService {
    private googleService;
    constructor(googleService: GoogleService);
    search(q: string): Promise<{
        areas: UnifiedSearchResult[];
        clubs: UnifiedSearchResult[];
        addresses: UnifiedSearchResult[];
        cities: UnifiedSearchResult[];
    }>;
    private searchAreas;
    private searchClubs;
    private searchGooglePlaces;
    private resolveLatLng;
}
//# sourceMappingURL=unifiedSearch.d.ts.map