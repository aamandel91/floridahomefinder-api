import { AutosuggestAddressDto, AutosuggestDto } from '../validate/autosuggest.js';
import MapboxService from './mapbox.js';
import RepliersService from './repliers.js';
import GoogleService from './google.js';
import type { AppConfig } from '../config.js';
export default class AutosuggestService {
    private mapboxService;
    private repliersService;
    private googleService;
    private config;
    constructor(mapboxService: MapboxService, repliersService: RepliersService, googleService: GoogleService, config: AppConfig);
    search(params: AutosuggestDto): Promise<{
        mapbox: {
            name: string;
            mapbox_id: string;
            feature_type: string;
            region: {
                region_code: string;
            };
            postcode: {
                name: string;
            };
            place: {
                name: string;
            };
            neighborhood: {
                name: string;
            };
        }[];
        listings: import("./repliers/listings.js").RplListingsSearchResponse;
    }>;
    address(params: AutosuggestAddressDto): Promise<{
        country: string;
        address: string;
        region: string;
        city: string;
        streetName: string;
        streetNumber: string;
        streetDirection: string;
        streetSuffix: string;
        google_place_id: string;
        fullAddress: string;
        streetSuffixFull: string;
    }[] | {
        country: string;
        region: string;
        zip: string;
        city: string;
        streetNumber: string;
        streetName: string;
        streetSuffix: string;
        streetSuffixFull: string;
        streetDirection: string;
        fullAddress: string;
        address: string;
        mapbox_id: string;
    }[]>;
    private mapboxAddress;
    private googleAddress;
    private suffixMap;
    private mapStreetSuffix;
}
//# sourceMappingURL=autosuggest.d.ts.map