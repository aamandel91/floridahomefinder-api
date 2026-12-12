import joi from 'joi';
import config from '../config.js';
// Base schema for common properties
const baseAutosuggestSchema = {
    lat: joi
        .string()
        .regex(/^(-?\d+(\.\d+)?)$/)
        .default(config.repliers.autosuggest.lat),
    long: joi
        .string()
        .regex(/^(-?\d+(\.\d+)?)$/)
        .default(config.repliers.autosuggest.long),
    mapboxSearchSession: joi.string().uuid(),
    searchSession: joi.string().uuid()
};
export const autosuggestSchema = joi
    .object()
    .keys({
    ...baseAutosuggestSchema,
    q: joi.string().min(3),
    resultsPerPage: joi
        .number()
        .positive()
        .max(config.repliers.autosuggest.max_results)
        .default(config.repliers.autosuggest.max_results_default)
})
    .or('mapboxSearchSession', 'searchSession');
export const autosuggestAddressSchema = joi
    .object()
    .keys({
    ...baseAutosuggestSchema,
    q: joi.string().min(1),
    radius: joi.number().positive().default(config.repliers.autosuggest.radius)
})
    .or('mapboxSearchSession', 'searchSession');
//# sourceMappingURL=autosuggest.js.map