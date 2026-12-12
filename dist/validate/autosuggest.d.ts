import joi from 'joi';
export interface BaseAutosuggestDto {
    q: string;
    lat: string;
    long: string;
    /**
     * @deprecated Use new {@link searchSession} field instead.
     */
    mapboxSearchSession: string;
    searchSession: string;
}
export interface AutosuggestDto extends BaseAutosuggestDto {
    resultsPerPage: number;
}
export interface AutosuggestAddressDto extends BaseAutosuggestDto {
    radius: number;
}
export declare const autosuggestSchema: joi.ObjectSchema<AutosuggestDto>;
export declare const autosuggestAddressSchema: joi.ObjectSchema<AutosuggestAddressDto>;
//# sourceMappingURL=autosuggest.d.ts.map