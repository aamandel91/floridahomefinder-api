import RepliersSearches, { RepliersSearchesFilterDto, RplMatchesFilterDto, RplSearchesCreateDto, RplSearchesUpdateDto } from './repliers/searches.js';
import type { AppConfig } from '../config.js';
export default class SearchesService {
    private repliers;
    private config;
    constructor(repliers: RepliersSearches, config: AppConfig);
    create(params: RplSearchesCreateDto): Promise<import("./repliers/searches.js").RplSearchesCreateResponse>;
    update(params: RplSearchesUpdateDto): Promise<import("./repliers/searches.js").RplSearchesUpdateResponse>;
    delete(params: {
        searchId: number;
        clientId: number;
    }): Promise<import("./repliers/searches.js").RplSearchesDeleteResponse>;
    getAll(params: RepliersSearchesFilterDto): Promise<import("./repliers/searches.js").RplSearchesFilterResponse>;
    getOne(searchId: number): Promise<{
        [x: string]: unknown;
    }>;
    getMatches(params: RplMatchesFilterDto): Promise<import("./repliers/searches.js").RplMatchesFilterResponse>;
}
//# sourceMappingURL=searches.d.ts.map