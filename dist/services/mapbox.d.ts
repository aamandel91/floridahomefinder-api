import type { AppConfig } from '../config.js';
export type ApiMethod = 'GET';
export interface ApiRequest {
    [key: string]: unknown;
}
export interface ApiResponse {
    [key: string]: unknown;
}
export interface MapboxSuggestRequest extends ApiRequest {
    q: string;
    language?: string;
    limit?: number;
    country?: string;
    proximity?: `${string},${string}`;
    types?: string;
}
export interface MapboxSuggestion {
    name: string;
    name_preferred: string;
    mapbox_id: string;
    feature_type: string;
    place_formatted: string;
    address: string;
    full_address: string;
    context: {
        country: {
            name: string;
            country_code: string;
        };
        region: {
            name: string;
            region_code: string;
        };
        postcode: {
            name: string;
        };
        district: {
            name: string;
        };
        place: {
            name: string;
        };
        locality: {
            name: string;
        };
        neighborhood: {
            name: string;
        };
        address: {
            id: string;
            name: string;
            address_number: string;
            street_name: string;
        };
        street: {
            name: string;
        };
    };
    language: string;
    maki: string;
    metadata: Record<string, unknown>;
    distance: number;
}
export interface MapboxSuggestResponse extends ApiResponse {
    suggestions: MapboxSuggestion[];
    attribution: string;
}
export default class MapboxService {
    private config;
    private axios;
    constructor(config: AppConfig);
    private request;
    suggest(session_token: string, params: MapboxSuggestRequest): Promise<MapboxSuggestResponse>;
}
//# sourceMappingURL=mapbox.d.ts.map