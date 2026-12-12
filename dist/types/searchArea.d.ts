import type { SearchAreaBounds } from '../lib/searchAreaBounds.js';
export type { SearchAreaBounds };
export interface SearchAreaZone {
    id: string;
    name: string;
    polygon: [number, number][][] | null;
}
export interface SearchAreaConfig {
    zones: SearchAreaZone[];
    bounds: SearchAreaBounds;
    selectedCounties?: string[];
    selectedCities?: string[];
    /** Admin-drawn include polygon — defines the primary service area */
    includePolygon?: [number, number][][] | null;
    /** Admin-drawn exclude polygon — always filters out listings within this area sitewide */
    excludePolygon?: [number, number][][] | null;
}
export declare const SEARCH_AREA_KEY = "search_area";
export declare const DEFAULT_SEARCH_AREA: SearchAreaConfig;
//# sourceMappingURL=searchArea.d.ts.map