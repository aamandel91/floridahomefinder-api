import joi from 'joi'
import { RplClass } from '../types/repliers.js'
import { rplClassSchema } from './common.js'
import communities from '../services/stats/communities.js'
import config from '../config.js'
import { activeCounties } from '../config/activeMarkets.js'

/** Resolve a county slug (e.g. "broward-county") to the Repliers area name (e.g. "Broward"). */
export function countySlugToName(slug: string): string | undefined {
  return activeCounties.find((c) => {
    const s = `${c.toLowerCase().replace(/\./g, '').replace(/\s+/g, '-')}-county`
    return s === slug
  })
}
export const statsWidgetsSchema = joi.object<StatsWidgetsDto>().keys({
  map: joi.alternatives(
    joi
      .array()
      .items(joi.array().items(joi.array().length(2).items(joi.number()))),
    joi.string()
  ),
  class: joi.alternatives(
    joi
      .array()
      .items(
        joi
          .string()
          .valid(...Object.values(RplClass))
          .required()
      )
      .single(),
    joi.string().custom((value, helpers) => {
      if (value === 'all') {
        return [RplClass.condo, RplClass.residential]
      } else {
        return helpers.error('Invalid value for class')
      }
    })
  ),
  area: joi.array().items(joi.string().max(100)).single(),
  city: joi.array().items(joi.string().max(100)).single(),
  neighborhood: joi.array().items(joi.string().max(100)).single(),
  district: joi.array().items(joi.string().max(100)).single(),
  community: joi.string().valid(...Object.keys(communities)),
  historyMonthsCount: joi.number().default(3).max(12)
})
export interface StatsWidgetsDto {
  map: [number, number][][]
  class: RplClass[]
  area: string[]
  city: string[]
  neighborhood: string[]
  district: string[]
  community: string
  historyMonthsCount: number
}
export const statsNeighborhoodsrankingSchema = joi
  .object<StatsNeighborhoodsrankingDto>()
  .keys({
    // city: joi.string().required(),
    class: rplClassSchema.required(),
    limit: joi.number().default(config.app.stats_top_n),
    sorting: joi
      .string()
      .valid('gainLowToHigh', 'gainHighToLow', 'avgHighToLow', 'avgLowToHigh')
      .default('gainHighToLow') // @see StatsNeighborhoodsrankingDto.sorting
  })
export interface StatsNeighborhoodsrankingDto {
  // city: string;
  class: RplClass[]
  limit: number
  sorting: 'gainLowToHigh' | 'gainHighToLow' | 'avgHighToLow' | 'avgLowToHigh'
}
export const statsCommunitiesSchema = joi.object<StatsCommunitiesDto>().keys({
  districtId: joi.number()
})
export interface StatsCommunitiesDto {
  districtId?: number
}

export const statsCountySchema = joi.object<StatsCountyDto>().keys({
  countySlug: joi.string().max(80).required().custom((value, helpers) => {
    if (!countySlugToName(value)) {
      return helpers.error('any.invalid')
    }
    return value
  }),
  class: joi.array().items(joi.string().valid('residential', 'condo', 'commercial').required()).single(),
  style: joi.array().items(joi.string().max(100)).single(),
  minPrice: joi.number().min(0),
  neighborhood: joi.array().items(joi.string().max(120)).single(),
})
export interface StatsCountyDto {
  countySlug: string
  class?: string[]
  style?: string[]
  minPrice?: number
  neighborhood?: string[]
}

export const statsCitySchema = joi.object<StatsCityDto>().keys({
  citySlug: joi.string().max(120).required(),
  class: joi.array().items(joi.string().valid('residential', 'condo', 'commercial').required()).single(),
  style: joi.array().items(joi.string().max(100)).single(),
  minPrice: joi.number().min(0),
  neighborhood: joi.array().items(joi.string().max(120)).single(),
})
export interface StatsCityDto {
  citySlug: string
  class?: string[]
  style?: string[]
  minPrice?: number
  neighborhood?: string[]
}
