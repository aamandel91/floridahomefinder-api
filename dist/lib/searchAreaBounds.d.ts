export interface SearchAreaBounds {
    minLng: number;
    maxLng: number;
    minLat: number;
    maxLat: number;
}
export declare const DEFAULT_SEARCH_AREA_BOUNDS: SearchAreaBounds;
/** Derive a bounding box from county/city names via Google Geocoding. */
export declare function computeBoundsFromAreas(counties: string[], cities: string[]): Promise<SearchAreaBounds>;
//# sourceMappingURL=searchAreaBounds.d.ts.map