import type { AppConfig } from '../config.js';
export type ApiMethod = 'GET';
export interface ApiRequest {
    [key: string]: unknown;
}
export interface ApiResponse {
    [key: string]: unknown;
}
export interface GoogleAutocompleteSuggestRequest extends ApiRequest {
    input: string;
    types: string;
    language: string;
    location: `${string},${string}`;
    components: string;
    radius: number;
    sessiontoken: string;
    strictbounds?: boolean;
    locationrestriction?: string;
}
export interface GoogleAutocompleteResponse extends ApiResponse {
    status: string;
    predictions: {
        description: string;
        matched_substrings: {
            length: number;
            offset: number;
        }[];
        place_id: string;
        reference: string;
        structured_formatting: {
            main_text: string;
            main_text_matched_substrings: {
                length: number;
                offset: number;
            }[];
            secondary_text: string;
        };
        terms: {
            offset: number;
            value: string;
        }[];
        types: string[];
    }[];
}
export interface GooglePlaceDetailsResponse extends ApiResponse {
    status: string;
    result: {
        geometry: {
            location: {
                lat: number;
                lng: number;
            };
        };
        name?: string;
        formatted_address?: string;
    };
}
export default class GoogledService {
    private config;
    private axios;
    constructor(config: AppConfig);
    private request;
    autocomplete(params: GoogleAutocompleteSuggestRequest): Promise<GoogleAutocompleteResponse>;
    placeDetails(placeId: string): Promise<GooglePlaceDetailsResponse>;
}
//# sourceMappingURL=google.d.ts.map