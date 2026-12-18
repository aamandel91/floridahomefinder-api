import joi from 'joi'
import {
  RplAggregates,
  RplClass,
  RplDateFormat,
  RplLastStatus,
  RplOperator,
  RplSimilarSortBy,
  RplSortBy,
  RplStandardStatus,
  RplStatus,
  RplType,
  RplYesNo
} from '../types/repliers.js'
import {
  appStateSchema,
  csvFieldValidator,
  dateSchema,
  mlsNumberSchema,
  rplLastStatus,
  rplOperatorSchema,
  rplSortBySchema,
  rplStandardStatusSchema,
  rplStatisticsSchema,
  rplStatusSchema,
  rplTypeSchema,
  rplYesNoSchema,
  stringArraySchema,
  userSchema
} from './common.js'
import config from '../config.js'
import _ from 'lodash'
export interface RplListingsAppState {
  user: Record<string, unknown>
}
export interface RplListingsSearchDto {
  agent?: string[]
  aggregates?: RplAggregates[]
  aggregateStatistics?: boolean
  amenities?: string[]
  area?: string[]
  balcony?: string[]
  basement?: string[]
  bathroomQuality?: string | string[]
  bedroomQuality?: string | string[]
  boardId?: number[]
  brokerage?: string
  businessSubType?: string[]
  businessType?: string[]
  city?: string[]
  class?: RplClass[]
  cluster?: boolean
  clusterFields?: string
  clusterLimit?: number
  clusterListingsThreshold?: number
  clusterPrecision?: number
  clusterStatistics?: boolean
  cooling?: string
  coverImage?: string
  den?: string
  diningRoomQuality?: string | string[]
  displayAddressOnInternet?: RplYesNo
  displayInternetEntireListing?: RplYesNo
  displayPublic?: RplYesNo
  district?: number[] | string[]
  driveway?: string[]
  exteriorConstruction?: string[]
  fields?: string
  frontOfStructureQuality?: string | string[]
  garage?: string[]
  hasAgents?: boolean
  hasImages?: boolean
  heating?: string[]
  kitchenQuality?: string | string[]
  lastStatus?: RplLastStatus[]
  /** Most recent list-price change direction. */
  lastPriceChangeType?: 'decrease' | 'increase'
  /** Price changed on/after this date (YYYY-MM-DD). */
  minPriceChangeDateTime?: RplDateFormat
  lat?: string
  livingRoomQuality?: string | string[]
  listDate?: RplDateFormat
  listings?: boolean
  locker?: string[]
  long?: string
  /** Coordinate rings, or those rings JSON-encoded. School-zone searches send the string form. */
  map?: [number, number][][] | string
  mapOperator?: RplOperator
  maxBaths?: number
  maxBeds?: number
  maxBedsPlus?: number
  maxKitchens?: number
  maxListDate?: string
  maxMaintenanceFee?: number
  maxOpenHouseDate?: RplDateFormat
  maxPrice?: number
  maxQuality?: number
  maxRepliersUpdatedOn?: RplDateFormat
  maxSoldDate?: RplDateFormat
  /** Closing/recording date upper bound (preferred over maxSoldDate — soldDate is contract date). */
  maxClosedDate?: RplDateFormat
  maxSoldPrice?: number
  maxSqft?: number
  maxTaxes?: number
  maxUnavailableDate?: RplDateFormat
  maxUpdatedOn?: RplDateFormat
  maxYearBuilt?: number
  /**
   * Full-bathroom minimum. Floored before search (2.5 → 2), then rewritten to
   * raw.BathroomsFull exclusions. Repliers minBaths counts total bathrooms.
   */
  minBaths?: number
  /** Repliers: half-bathroom count >= this value. 1 = must have a half bath. */
  minBathroomsHalf?: number
  minBeds?: number
  minBedsPlus?: number
  minGarageSpaces?: number
  minKitchens?: number
  minListDate?: RplDateFormat
  minOpenHouseDate?: RplDateFormat
  minParkingSpaces?: number
  minPrice?: number
  minLotSizeSqft?: number
  maxLotSizeSqft?: number
  minQuality?: number
  minRepliersUpdatedOn?: RplDateFormat
  minSoldDate?: RplDateFormat
  /** Closing/recording date lower bound (preferred over minSoldDate — soldDate is contract date). */
  minClosedDate?: RplDateFormat
  minSoldPrice?: number // string in docs
  minSqft?: number
  minUnavailableDate?: RplDateFormat
  minUpdatedOn?: RplDateFormat
  minYearBuilt?: RplDateFormat
  mlsNumber?: string[]
  neighborhood?: string[]
  officeId?: string
  /** Global AND/OR, and/or per-field `and:<field>` / `or:<field>` values. */
  operator?: RplOperator | string | string[]
  overallQuality?: string | string[]
  pageNum?: number
  propertyType?: string
  radius?: number
  resultsPerPage?: number
  search?: string
  searchFields?: string
  /** Site search-bar typeahead: fetch only the fields the scrubber needs. Not sent to Repliers. */
  lean?: boolean
  /** Set by the /listings/search routes: fetch only the caller's `fields` (plus scrubber fields). Not a query param. */
  fieldsOnly?: boolean
  /** Visitor-facing searches (routes, agent widget count) may be answered from Elasticsearch. Not a query param. */
  allowEs?: boolean
  sortBy?: RplSortBy
  sqft?: string[]
  statistics?: string
  standardStatus?: RplStandardStatus[]
  status?: RplStatus[]
  streetDirection?: string // W in examples, maybe enum with N, E, W, S?
  streetName?: string
  streetNumber?: string
  style?: string[]
  swimmingPool?: string[]
  type?: RplType[]
  unitNumber?: string
  updatedOn?: RplDateFormat
  waterSource?: string[]
  repliersUpdatedOn?: RplDateFormat
  sewer?: string[]
  state?: string
  streetSuffix?: string
  waterfront?: RplYesNo
  /** Seasonal rentals: month fields OR "seasonal" in remarks (repliers/seasonalFilter). */
  seasonal?: boolean
  /** Row 62 F3 — confirmed Repliers params (B1 gate). */
  gatedCommunity?: RplYesNo
  elevator?: RplYesNo
  newConstruction?: RplYesNo
  boatDock?: RplYesNo
  yearBuilt?: string[]
  zip?: string
  zoning?: string
  body?: {
    imageSearchItems?: RplImageSearchItem[]
  }
  app_state: RplListingsAppState
  ['raw.featured']?: string
  /** Wireframe More Filters 2.0 — verified exact-match raw MLS fields (Sep 14 2026). */
  ['raw.PoolPrivateYN']?: string
  /** Waterfront Yes/No. waterfront=Y/N is rewritten onto this flag (true/false). */
  ['raw.WaterfrontYN']?: string
  ['raw.SeniorCommunityYN']?: string
  ['raw.Levels']?: string
  ['raw.CustomProperty_MembershipRequiredYN']?: string
  ['raw.PetsAllowedYN']?: string
  /** Seasonal rental stats: monthly-priced leases only. */
  ['raw.LeaseAmountFrequency']?: string | string[]
  /** MLS new-construction flag. Named newConstruction=Y is ignored. */
  ['raw.NewConstructionYN']?: string
  /** For Rent only. Exact MLS value `Furnished`. */
  ['raw.Furnished']?: string | string[]
  ['raw.CustomProperty_CustomFields_HousingOlderPersonsAct']?: string
  ['raw.View']?: string[]
  ['raw.WaterfrontFeatures']?: string[]
  ['raw.WindowFeatures']?: string[]
  ['raw.ExteriorFeatures']?: string[]
  /** Beaches board storm values (ImpactGlass, CompleteImpactGlass, …). */
  ['raw.CustomProperty_StormProtection']?: string[]
  ['raw.Appliances']?: string[]
  ['raw.InteriorFeatures']?: string[]
  ['raw.CustomProperty_Restrictions']?: string[]
  /** Matrix Total Stories. Exact "1"/"2", or not: exclusions for 3+. */
  ['raw.StoriesTotal']?: string | string[]
  /**
   * F-8: At least one bedroom on the main floor.
   * gte:1 returns 0; search as not:0 and not:null.
   */
  ['raw.MainLevelBedrooms']?: string | string[]
  /** @deprecated Empty on boards 175+177. Rewritten to raw.ListingTerms. */
  ['raw.FinancingTerms']?: string | string[]
  /** F-12: Accepted financing (FHA, VaLoan, …). OR of contains: tokens. */
  ['raw.ListingTerms']?: string | string[]
  /** F-3: Unit entry floor. Min is not: exclusions (gte: returns 0); max is enumerated. */
  ['raw.EntryLevel']?: string | string[]
  /** F-11: Lot feature tokens (CornerLot, CulDeSac, FruitTrees, …). OR of contains: tokens. */
  ['raw.LotFeatures']?: string | string[]
  /** F-11: Sidewalks. Sidewalks on community features. */
  ['raw.CommunityFeatures']?: string | string[]
  /** Pool Bathroom. OutsideBathAccess on the pool feature list. */
  ['raw.PoolFeatures']?: string | string[]
  /** Private Rooftop Terrace. Rooftop on patio and porch features. */
  ['raw.PatioAndPorchFeatures']?: string | string[]
  /** School attendance zone pages: the MLS school spellings (repeated = OR). */
  ['raw.ElementarySchool']?: string | string[]
  ['raw.MiddleOrJuniorSchool']?: string | string[]
  ['raw.HighSchool']?: string | string[]
  /** F-15: Pets allowed multi-value (CatsOK, DogsOK). OR of contains: tokens. */
  ['raw.PetsAllowed']?: string | string[]
  /** All Amenities tokens that the amenities parameter cannot match. AND of contains: tokens. */
  ['raw.AssociationAmenities']?: string | string[]
  /** Niche pages: no-HOA homes (exact true/false). */
  ['raw.AssociationYN']?: string
  /** Niche pages: foreclosures & short sales (contains:RealEstateOwned, contains:InForeclosure, contains:ShortSale). */
  ['raw.SpecialListingConditions']?: string | string[]
  /** LiveBy location IDs from /locations/autocomplete. */
  locationId?: string[]
}
const listingsCountOmittedFields = [
  'fields',
  'app_state',
  'listings',
  'resultsPerPage',
  'pageNum',
  'sortBy',
  'app_state'
]
export interface RplListingsCountDto
  extends Omit<
    RplListingsSearchDto,
    (typeof listingsCountOmittedFields)[number]
  > {}
export const listingSearchSchemaKeys = {
  app_state: appStateSchema,
  agent: stringArraySchema,
  aggregates: joi.string(),
  aggregateStatistics: joi.boolean(),
  amenities: stringArraySchema,
  area: stringArraySchema,
  balcony: stringArraySchema,
  basement: stringArraySchema,
  bathroomQuality: stringArraySchema,
  bedroomQuality: stringArraySchema,
  boardId: joi
    .array()
    .items(joi.number())
    .single()
    .default(config.settings.defaults.boardId),
  brokerage: joi.string().max(70),
  businessSubType: stringArraySchema,
  businessType: stringArraySchema,
  city: stringArraySchema,
  class: joi
    .array()
    .items(joi.string().valid(...Object.keys(RplClass)))
    .single(),
  cluster: joi.boolean(),
  clusterFields: joi.string(),
  clusterLimit: joi.when('aggregates', {
    is: joi.string().valid(RplAggregates.map).required(),
    then: joi.number().min(1).max(200).optional(),
    otherwise: joi.forbidden()
  }),
  clusterPrecision: joi.when('aggregates', {
    is: joi.string().valid(RplAggregates.map).required(),
    then: joi.number().min(1).max(29).optional(),
    otherwise: joi.forbidden()
  }),
  clusterListingsThreshold: joi.number().min(0).integer(),
  clusterStatistics: joi.boolean(),
  coverImage: joi.string().max(20),
  cooling: joi.string().max(20),
  den: joi.string().max(20),
  displayAddressOnInternet: rplYesNoSchema,
  displayInternetEntireListing: rplYesNoSchema,
  displayPublic: rplYesNoSchema,
  district: joi.array().items(joi.number().integer()).single(),
  diningRoomQuality: stringArraySchema,
  driveway: stringArraySchema,
  exteriorConstruction: stringArraySchema,
  fields: joi.string(),
  frontOfStructureQuality: stringArraySchema,
  garage: stringArraySchema,
  hasAgents: joi.bool(),
  hasImages: joi.bool(),
  heating: stringArraySchema,
  kitchenQuality: stringArraySchema,
  lastStatus: rplLastStatus,
  lastPriceChangeType: joi.string().valid('decrease', 'increase'),
  minPriceChangeDateTime: dateSchema,
  lat: joi.string(),
  listDate: dateSchema,
  listings: joi.bool(),
  livingRoomQuality: stringArraySchema,
  locker: stringArraySchema,
  long: joi.string(),
  map: joi.alternatives(
    joi
      .array()
      .items(joi.array().items(joi.array().length(2).items(joi.number()))),
    joi.string()
  ),
  mapOperator: rplOperatorSchema,
  maxBaths: joi.number().positive().integer(),
  maxBeds: joi.number().positive().integer(),
  // Allow 0: Repliers treats maxBedsPlus=0 as "no plus/den rooms" for exact-bed match.
  maxBedsPlus: joi.number().min(0).integer(),
  maxKitchens: joi.number().positive().integer(),
  maxListDate: dateSchema,
  // Allow 0: Repliers treats maxMaintenanceFee=0 as "fee IS NULL or = 0"
  // (the documented no-stated-HOA pattern). .positive() blocked this.
  maxMaintenanceFee: joi.number().min(0).integer(),
  maxOpenHouseDate: dateSchema,
  maxPrice: joi.number().positive().integer(),
  maxQuality: joi.number().positive(),
  maxRepliersUpdatedOn: dateSchema,
  maxSoldDate: dateSchema,
  maxClosedDate: dateSchema,
  maxSoldPrice: joi.number().positive().integer(),
  maxSqft: joi.number().positive().integer(),
  maxTaxes: joi.number().positive().integer(),
  maxUnavailableDate: dateSchema,
  maxUpdatedOn: dateSchema,
  maxYearBuilt: joi.number().positive().integer(),
  minBaths: joi.number().positive().custom((value, helpers) => {
    const floored = Math.floor(Number(value))
    if (!Number.isFinite(floored) || floored < 1) {
      return helpers.error('number.positive')
    }
    return floored
  }),
  minBathroomsHalf: joi.number().positive().integer(),
  minBeds: joi.number().positive().integer(),
  minBedsPlus: joi.number().positive().integer(),
  minGarageSpaces: joi.number().positive().integer(),
  minKitchens: joi.number().positive().integer(),
  minListDate: dateSchema,
  minOpenHouseDate: dateSchema,
  minParkingSpaces: joi.number().positive().integer(),
  minPrice: joi.number().positive().integer(),
  minLotSizeSqft: joi.number().positive().integer(),
  maxLotSizeSqft: joi.number().positive().integer(),
  minQuality: joi.number().positive().allow(0),
  minRepliersUpdatedOn: dateSchema,
  minSoldDate: dateSchema,
  minClosedDate: dateSchema,
  minSoldPrice: joi.number().positive().integer(),
  minSqft: joi.number().positive().integer(),
  minUnavailableDate: dateSchema,
  minUpdatedOn: dateSchema,
  minYearBuilt: joi.number().positive().integer(),
  mlsNumber: joi.array().items(mlsNumberSchema).single(),
  neighborhood: stringArraySchema,
  officeId: joi.string(),
  operator: rplOperatorSchema,
  overallQuality: stringArraySchema,
  pageNum: joi.number().positive().integer(),
  propertyType: stringArraySchema,
  radius: joi.number().positive().integer(),
  // Item 41 — sold inquiries hard-capped at 500; apply the same ceiling to all
  // listing searches so a single page cannot exceed the VOW inquiry limit.
  resultsPerPage: joi.number().positive().integer().max(500),
  search: joi.string(),
  searchFields: joi.string(),
  lean: joi.boolean(),
  sortBy: rplSortBySchema,
  sqft: stringArraySchema,
  statistics: rplStatisticsSchema,
  //rplStatistics,
  status: rplStatusSchema,
  standardStatus: rplStandardStatusSchema,
  streetDirection: joi.string(),
  streetName: joi.string(),
  streetNumber: joi.string(),
  zip: stringArraySchema,
  style: stringArraySchema,
  swimmingPool: stringArraySchema,
  type: rplTypeSchema,
  unitNumber: joi.string(),
  updatedOn: dateSchema,
  waterSource: stringArraySchema,
  repliersUpdatedOn: dateSchema,
  sewer: stringArraySchema,
  state: joi.string(),
  streetSuffix: joi.string(),
  waterfront: rplYesNoSchema,
  seasonal: joi.boolean(),
  // Row 62 F3 — confirmed Repliers params (B1 gate):
  gatedCommunity: rplYesNoSchema,
  elevator: rplYesNoSchema,
  newConstruction: rplYesNoSchema,
  boatDock: rplYesNoSchema,
  yearBuilt: stringArraySchema,
  ['raw.featured']: joi.string(),
  // Wireframe More Filters 2.0 — verified exact-match raw MLS fields (Sep 14 2026).
  // Values are strings ("true"/"false"/"One") matching Repliers' raw-field filter.
  ['raw.PoolPrivateYN']: joi.string().valid('true', 'false', 'True', 'False'),
  ['raw.WaterfrontYN']: joi.string().valid('true', 'false', 'True', 'False'),
  ['raw.SeniorCommunityYN']: joi.string().valid('true', 'false', 'True', 'False'),
  ['raw.Levels']: joi.string().max(40),
  ['raw.CustomProperty_MembershipRequiredYN']: joi
    .string()
    .valid('true', 'false', 'True', 'False'),
  ['raw.PetsAllowedYN']: joi.string().valid('true', 'false', 'True', 'False'),
  ['raw.LeaseAmountFrequency']: stringArraySchema,
  ['raw.NewConstructionYN']: joi.string().valid('true', 'false', 'True', 'False'),
  // Furnished rentals: Furnished, Partially, Negotiable (FHF More Filters).
  ['raw.Furnished']: joi
    .array()
    .items(joi.string().valid('Furnished', 'Partially', 'Negotiable'))
    .single(),
  ['raw.CustomProperty_CustomFields_HousingOlderPersonsAct']: joi
    .string()
    .valid('No HOPA', 'Verified', 'Unverified'),
  ['details.furnished']: stringArraySchema,
  // Token membership in comma-delimited RESO multi-select fields.
  ['raw.View']: stringArraySchema,
  ['raw.WaterfrontFeatures']: stringArraySchema,
  ['raw.WindowFeatures']: stringArraySchema,
  ['raw.ExteriorFeatures']: stringArraySchema,
  ['raw.CustomProperty_StormProtection']: stringArraySchema,
  ['raw.Appliances']: stringArraySchema,
  ['raw.InteriorFeatures']: stringArraySchema,
  ['raw.CustomProperty_Restrictions']: stringArraySchema,
  ['raw.StoriesTotal']: stringArraySchema,
  // F-8: At least one main-floor bedroom. gte:1 is rewritten to not:0 + not:null.
  ['raw.MainLevelBedrooms']: stringArraySchema,
  // F-12: empty legacy field. Rewritten onto raw.ListingTerms before search.
  ['raw.FinancingTerms']: stringArraySchema,
  // F-12: Accepted financing — OR of contains: tokens on the live field.
  ['raw.ListingTerms']: stringArraySchema,
  // F-3: Unit entry floor number — gte:N, lte:N, exact string, or enumerated array.
  ['raw.EntryLevel']: stringArraySchema,
  // F-11: Lot features — OR of contains: tokens.
  ['raw.LotFeatures']: stringArraySchema,
  // F-11: Sidewalks — contains:Sidewalks on community features.
  ['raw.CommunityFeatures']: stringArraySchema,
  // Pool Bathroom — OutsideBathAccess on raw.PoolFeatures.
  ['raw.PoolFeatures']: stringArraySchema,
  // Private Rooftop Terrace — Rooftop on raw.PatioAndPorchFeatures.
  ['raw.PatioAndPorchFeatures']: stringArraySchema,
  // School attendance zone pages — the MLS school spellings (repeated = OR).
  ['raw.ElementarySchool']: stringArraySchema,
  ['raw.MiddleOrJuniorSchool']: stringArraySchema,
  ['raw.HighSchool']: stringArraySchema,
  // F-15: Pets multi-value (CatsOK, DogsOK) — OR of contains: tokens.
  ['raw.PetsAllowed']: stringArraySchema,
  // All Amenities tokens that the amenities parameter cannot match — AND of contains: tokens.
  ['raw.AssociationAmenities']: stringArraySchema,
  // Niche pages: no-HOA homes and foreclosures.
  ['raw.AssociationYN']: joi.string().valid('true', 'false', 'True', 'False'),
  ['raw.SpecialListingConditions']: stringArraySchema,
  /** LiveBy /locations/autocomplete IDs — attendance zones, ZIPs, counties, districts. */
  locationId: stringArraySchema,
  body: joi.object().keys({
    imageSearchItems: joi
      .array()
      .items(
        joi
          .object()
          .keys({
            type: joi.string().required(),
            value: joi.string(),
            url: joi.string(),
            boost: joi.number().sign('positive').required()
          })
          .or('value', 'url')
      )
      .min(1)
  })
}
export const listingSearchSchema = joi
  .object<RplListingsSearchDto>()
  .keys(listingSearchSchemaKeys)
  .with('radius', ['long', 'lat'])
// .with("radius", "state.user"); //Example: require "radius" for authorized users;

const listingCountSchemaKeys = _.omit(
  listingSearchSchemaKeys,
  listingsCountOmittedFields
)
export const listingCountSchema = joi
  .object<RplListingsCountDto>()
  .keys(listingCountSchemaKeys)
export interface RplImageSearchItemBase {
  type: string
  boost: number
}
export interface RplImageSearchValue extends RplImageSearchItemBase {
  type: 'text'
  value: string
}
export interface RplImageSearchUrl extends RplImageSearchItemBase {
  type: 'image'
  url: string
}
export type RplImageSearchItem = RplImageSearchValue | RplImageSearchUrl
export interface RplListingsSimilarDto {
  boardId?: number[]
  listPriceRange?: number
  radius?: number
  sortBy?: RplSimilarSortBy
  propertyId: string
  fields?: string
  app_state: RplListingsAppState
}
export const listingSimilarSchema = joi.object<RplListingsSimilarDto>().keys({
  boardId: joi
    .array()
    .items(joi.number())
    .single()
    .default(config.settings.defaults.boardId),
  listPriceRange: joi.number().positive().integer(),
  radius: joi.number().positive().integer(),
  sortBy: joi.string().valid(...Object.values(RplSimilarSortBy)),
  propertyId: joi.string(),
  fields: joi.string(),
  app_state: appStateSchema
})
export interface RplListingsLocationsDto {
  area?: string
  city?: string
  neighborhood?: string
  class: RplClass[]
  boardId?: number
  dropCoordinates: boolean
  activeCountLimit?: number
}
export const listingsLocationsSchema = joi
  .object<RplListingsLocationsDto>()
  .keys({
    area: joi.string(),
    city: joi.string(),
    neighborhood: joi.string(),
    class: joi.array().items(joi.string().valid(...Object.keys(RplClass))),
    boardId: joi.number(),
    dropCoordinates: joi.boolean(),
    activeCountLimit: joi.number().default(5)
  })
export const listingsSingleSchema = joi.object<RplListingsSingleDto>().keys({
  mlsNumber: mlsNumberSchema.required(),
  boardId: joi.number().required(),
  fields: joi.string(),
  /** Ticket 27 — embed LiveBy locations in the single-listing response. */
  locations: joi.boolean(),
  locationsSource: joi.string(),
  locationsType: stringArraySchema,
  /** Photo-only fetch for card carousels: skip details/history/office. */
  lean: joi.boolean(),
  app_state: appStateSchema
})
export interface RplListingsSingleDto {
  mlsNumber?: string
  boardId?: number
  fields?: string
  lean?: boolean
  locations?: boolean
  locationsSource?: string
  locationsType?: string[]
  app_state?: RplListingsAppState
}
export const nlpSchema = joi.object<RplNlpDto>().keys({
  prompt: joi.string().required(),
  nlpId: joi.string(),
  listings: joi.boolean(),
  fields: joi.string(),
  nlpVersion: joi.string(),
  state: joi.object().keys({
    user: userSchema
  })
})
export interface RplNlpDto {
  prompt: string
  nlpId?: string
  listings?: boolean
  fields?: string
  nlpVersion?: string
  state?: {
    user: Record<string, unknown>
  }
}
