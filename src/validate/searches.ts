import joi from 'joi'
import {
  RepliersSearchesFilterDto,
  RplMatchesFilterDto,
  RplSearchesCreateDto,
  RplSearchesUpdateDto
} from '../services/repliers/searches.js'
import { rplClassSchema, rplTypeSingleSchema } from './common.js'

/**
 * @openapi
 * components:
 *    schemas:
 *       RplSavedSearch:
 *          type: object
 *          properties:
 *             streetNumber:
 *                type: array
 *                items:
 *                   type: string
 *             streetNames:
 *                type: array
 *                items:
 *                   type: string
 *             minBeds:
 *                type: number
 *                format: int32
 *                minimum: 0
 *             maxBeds:
 *                type: number
 *                format: int32
 *                minimum: 0
 *             maxMaintenanceFee:
 *                type: number
 *                format: int32
 *                minimum: 0
 *                description: >
 *                  Repliers filters listings where fee ≤ this value.
 *                  0 means "fee IS NULL or = 0" (no stated HOA); positive
 *                  values exclude null-fee listings.
 *             minBaths:
 *                type: number
 *                format: int32
 *                minimum: 0
 *             maxBaths:
 *                type: number
 *                format: int32
 *                minimum: 0
 *             areas:
 *                type: array
 *                items:
 *                   type: string
 *             cities:
 *                type: array
 *                items:
 *                   type: string
 *             neighborhoods:
 *                type: array
 *                items:
 *                   type: string
 *             notificationFrequency:
 *                type: string
 *                enum: [instant, daily, weekly, monthly]
 *             maxPrice:
 *                type: number
 *                format: int32
 *                minimum: 0
 *             minPrice:
 *                type: number
 *                format: int32
 *                minimum: 0
 *             propertyTypes:
 *                type: array
 *                items:
 *                   type: string
 *             styles:
 *                type: array
 *                items:
 *                   type: string
 *             map:
 *                type: string
 *                format: json
 *             status:
 *                type: boolean
 *             type:
 *                $ref: '#/components/schemas/RplType'
 *             class:
 *                $ref: '#/components/schemas/RplClass'
 *             minGarageSpaces:
 *                type: number
 *                format: int32
 *                minimum: 0
 *             minKitchens:
 *                type: number
 *                format: int32
 *                minimum: 0
 *             minParkingSpaces:
 *                type: number
 *                format: int32
 *                minimum: 0
 *             basement:
 *                type: array
 *                items:
 *                   type: string
 *             soldNotifications:
 *                type: boolean
 *             priceChangeNotifications:
 *                type: boolean
 *             sewer:
 *                type: array
 *                items:
 *                   type: string
 *             heating:
 *                type: array
 *                items:
 *                   type: string
 *             swimmingPool:
 *                type: array
 *                items:
 *                   type: string
 *             waterSource:
 *                type: array
 *                items:
 *                   type: string
 *          required: [type, class]
 */
export const searchesCreateSchema = joi.object<RplSearchesCreateDto>().keys({
  clientId: joi.number().positive().required(),
  name: joi.string(),
  streetNumbers: joi.array().items(joi.string()),
  streetNames: joi.array().items(joi.string()),
  minBeds: joi.number().integer().positive(),
  maxBeds: joi.number().integer().positive(),
  // Allow 0: Repliers treats maxMaintenanceFee=0 as "fee IS NULL or = 0",
  // which is the documented way to filter for no-stated-HOA. The old .positive()
  // (> 0) blocked this and forced the incorrect =1 workaround.
  maxMaintenanceFee: joi.number().integer().min(0),
  minBaths: joi.number().positive().custom((value, helpers) => {
    const floored = Math.floor(Number(value))
    if (!Number.isFinite(floored) || floored < 1) {
      return helpers.error('number.positive')
    }
    return floored
  }),
  maxBaths: joi.number().integer().positive(),
  areas: joi.array().items(joi.string()),
  cities: joi.array().items(joi.string()),
  neighborhoods: joi.array().items(joi.string()),
  notificationFrequency: joi
    .string()
    .valid('instant', 'daily', 'weekly', 'monthly'),
  // minPrice / maxPrice are optional: when omitted Repliers applies no price
  // bound, which is the correct behaviour for a search saved without a price
  // filter.  Previously we forced sentinel values (first 5_000_000, then
  // 99_999_999) which silently capped Repliers' notification matching.
  maxPrice: joi.number().integer().positive(),
  minPrice: joi.number().integer().positive(),
  propertyTypes: joi.array().items(joi.string()),
  styles: joi.array().items(joi.string()),
  map: joi.alternatives(
    joi
      .array()
      .items(joi.array().items(joi.array().length(2).items(joi.number()))),
    joi.string()
  ),
  status: joi.boolean(),
  type: rplTypeSingleSchema.required(),
  class: rplClassSchema.required(),
  minGarageSpaces: joi.number().integer().positive(),
  minKitchens: joi.number().integer().positive(),
  minParkingSpaces: joi.number().integer().positive(),
  basement: joi.array().items(joi.string()),
  soldNotifications: joi.boolean(),
  priceChangeNotifications: joi.boolean(),
  sewer: joi.array().items(joi.string()),
  heating: joi.array().items(joi.string()),
  swimmingPool: joi.array().items(joi.string()),
  waterSource: joi.array().items(joi.string())
})
export const searchesUpdateSchema = searchesCreateSchema.append<
  RplSearchesCreateDto,
  RplSearchesUpdateDto
>({
  searchId: joi.number().integer().positive().required()
})
export const searchsFilterSchema = joi
  .object<RepliersSearchesFilterDto>()
  .keys({
    clientId: joi.number().integer().positive()
  })
export const searchesDeleteSchema = joi
  .object<{
    searchId: number
    clientId: number
  }>()
  .keys({
    clientId: joi.number().integer().positive(),
    searchId: joi.number().integer().positive()
  })
export const searchesGetSchema = joi
  .object<{
    searchId: number
  }>()
  .keys({
    searchId: joi.number().integer().positive().required()
  })
export const searchesMatchesSchema = joi
  .object<RplMatchesFilterDto>()
  .keys({
    searchId: joi.number().integer().positive().required(),
    pageNum: joi.number().integer().positive(),
    resultsPerPage: joi.number().integer().positive().max(500),
    startDate: joi.string().isoDate(),
    endDate: joi.string().isoDate(),
    lastStatus: joi
      .string()
      .valid('Sus', 'Exp', 'Sld', 'Ter', 'Dft', 'Lsd', 'Sc', 'Lc', 'Pc', 'Ext', 'New'),
    liked: joi.boolean(),
    matchId: joi.number().integer().positive(),
    sortBy: joi.string().valid('updatedOnDesc', 'createdOnDesc'),
    status: joi.string().valid('A', 'U')
  })
