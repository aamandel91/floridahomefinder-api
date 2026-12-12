import joi from 'joi';
import { RplAggregates, RplClass, RplSimilarSortBy } from '../types/repliers.js';
import { appStateSchema, dateSchema, mlsNumberSchema, rplLastStatus, rplOperatorSchema, rplSortBySchema, rplStandardStatusSchema, rplStatisticsSchema, rplStatusSchema, rplTypeSchema, rplYesNoSchema, stringArraySchema, userSchema } from './common.js';
import config from '../config.js';
import _ from 'lodash';
const listingsCountOmittedFields = [
    'fields',
    'app_state',
    'listings',
    'resultsPerPage',
    'pageNum',
    'sortBy',
    'app_state'
];
const listingSearchSchemaKeys = {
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
    lat: joi.string(),
    listDate: dateSchema,
    listings: joi.bool(),
    livingRoomQuality: stringArraySchema,
    locker: stringArraySchema,
    long: joi.string(),
    map: joi.alternatives(joi
        .array()
        .items(joi.array().items(joi.array().length(2).items(joi.number()))), joi.string()),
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
        const floored = Math.floor(Number(value));
        if (!Number.isFinite(floored) || floored < 1) {
            return helpers.error('number.positive');
        }
        return floored;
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
    ['raw.NewConstructionYN']: joi.string().valid('true', 'false', 'True', 'False'),
    ['raw.Furnished']: joi.string().valid('Furnished'),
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
    // F-15: Pets multi-value (CatsOK, DogsOK) — OR of contains: tokens.
    ['raw.PetsAllowed']: stringArraySchema,
    // All Amenities tokens that the amenities parameter cannot match — AND of contains: tokens.
    ['raw.AssociationAmenities']: stringArraySchema,
    /** LiveBy /locations/autocomplete IDs — attendance zones, ZIPs, counties, districts. */
    locationId: stringArraySchema,
    body: joi.object().keys({
        imageSearchItems: joi
            .array()
            .items(joi
            .object()
            .keys({
            type: joi.string().required(),
            value: joi.string(),
            url: joi.string(),
            boost: joi.number().sign('positive').required()
        })
            .or('value', 'url'))
            .min(1)
    })
};
export const listingSearchSchema = joi
    .object()
    .keys(listingSearchSchemaKeys)
    .with('radius', ['long', 'lat']);
// .with("radius", "state.user"); //Example: require "radius" for authorized users;
const listingCountSchemaKeys = _.omit(listingSearchSchemaKeys, listingsCountOmittedFields);
export const listingCountSchema = joi
    .object()
    .keys(listingCountSchemaKeys);
export const listingSimilarSchema = joi.object().keys({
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
});
export const listingsLocationsSchema = joi
    .object()
    .keys({
    area: joi.string(),
    city: joi.string(),
    neighborhood: joi.string(),
    class: joi.array().items(joi.string().valid(...Object.keys(RplClass))),
    boardId: joi.number(),
    dropCoordinates: joi.boolean(),
    activeCountLimit: joi.number().default(5)
});
export const listingsSingleSchema = joi.object().keys({
    mlsNumber: mlsNumberSchema.required(),
    boardId: joi.number().required(),
    fields: joi.string(),
    /** Ticket 27 — embed LiveBy locations in the single-listing response. */
    locations: joi.boolean(),
    locationsSource: joi.string(),
    locationsType: stringArraySchema,
    app_state: appStateSchema
});
export const nlpSchema = joi.object().keys({
    prompt: joi.string().required(),
    nlpId: joi.string(),
    listings: joi.boolean(),
    fields: joi.string(),
    nlpVersion: joi.string(),
    state: joi.object().keys({
        user: userSchema
    })
});
//# sourceMappingURL=listings.js.map