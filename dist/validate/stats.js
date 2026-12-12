import joi from 'joi';
import { RplClass } from '../types/repliers.js';
import { rplClassSchema } from './common.js';
import communities from '../services/stats/communities.js';
import config from '../config.js';
import { activeCounties } from '../config/activeMarkets.js';
/** Resolve a county slug (e.g. "broward-county") to the Repliers area name (e.g. "Broward"). */
export function countySlugToName(slug) {
    return activeCounties.find((c) => {
        const s = `${c.toLowerCase().replace(/\./g, '').replace(/\s+/g, '-')}-county`;
        return s === slug;
    });
}
export const statsWidgetsSchema = joi.object().keys({
    map: joi.alternatives(joi
        .array()
        .items(joi.array().items(joi.array().length(2).items(joi.number()))), joi.string()),
    class: joi.alternatives(joi
        .array()
        .items(joi
        .string()
        .valid(...Object.values(RplClass))
        .required())
        .single(), joi.string().custom((value, helpers) => {
        if (value === 'all') {
            return [RplClass.condo, RplClass.residential];
        }
        else {
            return helpers.error('Invalid value for class');
        }
    })),
    area: joi.array().items(joi.string().max(100)).single(),
    city: joi.array().items(joi.string().max(100)).single(),
    neighborhood: joi.array().items(joi.string().max(100)).single(),
    district: joi.array().items(joi.string().max(100)).single(),
    community: joi.string().valid(...Object.keys(communities)),
    historyMonthsCount: joi.number().default(3).max(12)
});
export const statsNeighborhoodsrankingSchema = joi
    .object()
    .keys({
    // city: joi.string().required(),
    class: rplClassSchema.required(),
    limit: joi.number().default(config.app.stats_top_n),
    sorting: joi
        .string()
        .valid('gainLowToHigh', 'gainHighToLow', 'avgHighToLow', 'avgLowToHigh')
        .default('gainHighToLow') // @see StatsNeighborhoodsrankingDto.sorting
});
export const statsCommunitiesSchema = joi.object().keys({
    districtId: joi.number()
});
export const statsCountySchema = joi.object().keys({
    countySlug: joi.string().max(80).required().custom((value, helpers) => {
        if (!countySlugToName(value)) {
            return helpers.error('any.invalid');
        }
        return value;
    }),
    class: joi.array().items(joi.string().valid('residential', 'condo', 'commercial').required()).single(),
    style: joi.array().items(joi.string().max(100)).single(),
    minPrice: joi.number().min(0),
    neighborhood: joi.array().items(joi.string().max(120)).single(),
});
export const statsCitySchema = joi.object().keys({
    citySlug: joi.string().max(120).required(),
    class: joi.array().items(joi.string().valid('residential', 'condo', 'commercial').required()).single(),
    style: joi.array().items(joi.string().max(100)).single(),
    minPrice: joi.number().min(0),
    neighborhood: joi.array().items(joi.string().max(120)).single(),
});
//# sourceMappingURL=stats.js.map