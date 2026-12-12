import joi from 'joi';
import { RplAggregates, RplClass, RplDateFormat, RplLastStatus, RplOperator, RplSimilarSortBy, RplSortBy, RplStandardStatus, RplStatus, RplType, RplYesNo } from '../types/repliers.js';
export interface RplListingsAppState {
    user: Record<string, unknown>;
}
export interface RplListingsSearchDto {
    agent?: string[];
    aggregates?: RplAggregates[];
    aggregateStatistics?: boolean;
    amenities?: string[];
    area?: string[];
    balcony?: string[];
    basement?: string[];
    bathroomQuality?: string | string[];
    bedroomQuality?: string | string[];
    boardId?: number[];
    brokerage?: string;
    businessSubType?: string[];
    businessType?: string[];
    city?: string[];
    class?: RplClass[];
    cluster?: boolean;
    clusterFields?: string;
    clusterLimit?: number;
    clusterListingsThreshold?: number;
    clusterPrecision?: number;
    clusterStatistics?: boolean;
    cooling?: string;
    coverImage?: string;
    den?: string;
    diningRoomQuality?: string | string[];
    displayAddressOnInternet?: RplYesNo;
    displayInternetEntireListing?: RplYesNo;
    displayPublic?: RplYesNo;
    district?: number[] | string[];
    driveway?: string[];
    exteriorConstruction?: string[];
    fields?: string;
    frontOfStructureQuality?: string | string[];
    garage?: string[];
    hasAgents?: boolean;
    hasImages?: boolean;
    heating?: string[];
    kitchenQuality?: string | string[];
    lastStatus?: RplLastStatus[];
    /** Most recent list-price change direction. */
    lastPriceChangeType?: 'decrease' | 'increase';
    lat?: string;
    livingRoomQuality?: string | string[];
    listDate?: RplDateFormat;
    listings?: boolean;
    locker?: string[];
    long?: string;
    /** Coordinate rings, or those rings JSON-encoded. School-zone searches send the string form. */
    map?: [number, number][][] | string;
    mapOperator?: RplOperator;
    maxBaths?: number;
    maxBeds?: number;
    maxBedsPlus?: number;
    maxKitchens?: number;
    maxListDate?: string;
    maxMaintenanceFee?: number;
    maxOpenHouseDate?: RplDateFormat;
    maxPrice?: number;
    maxQuality?: number;
    maxRepliersUpdatedOn?: RplDateFormat;
    maxSoldDate?: RplDateFormat;
    /** Closing/recording date upper bound (preferred over maxSoldDate — soldDate is contract date). */
    maxClosedDate?: RplDateFormat;
    maxSoldPrice?: number;
    maxSqft?: number;
    maxTaxes?: number;
    maxUnavailableDate?: RplDateFormat;
    maxUpdatedOn?: RplDateFormat;
    maxYearBuilt?: number;
    /**
     * Full-bathroom minimum. Floored before search (2.5 → 2), then rewritten to
     * raw.BathroomsFull exclusions. Repliers minBaths counts total bathrooms.
     */
    minBaths?: number;
    /** Repliers: half-bathroom count >= this value. 1 = must have a half bath. */
    minBathroomsHalf?: number;
    minBeds?: number;
    minBedsPlus?: number;
    minGarageSpaces?: number;
    minKitchens?: number;
    minListDate?: RplDateFormat;
    minOpenHouseDate?: RplDateFormat;
    minParkingSpaces?: number;
    minPrice?: number;
    minLotSizeSqft?: number;
    maxLotSizeSqft?: number;
    minQuality?: number;
    minRepliersUpdatedOn?: RplDateFormat;
    minSoldDate?: RplDateFormat;
    /** Closing/recording date lower bound (preferred over minSoldDate — soldDate is contract date). */
    minClosedDate?: RplDateFormat;
    minSoldPrice?: number;
    minSqft?: number;
    minUnavailableDate?: RplDateFormat;
    minUpdatedOn?: RplDateFormat;
    minYearBuilt?: RplDateFormat;
    mlsNumber?: string[];
    neighborhood?: string[];
    officeId?: string;
    /** Global AND/OR, and/or per-field `and:<field>` / `or:<field>` values. */
    operator?: RplOperator | string | string[];
    overallQuality?: string | string[];
    pageNum?: number;
    propertyType?: string;
    radius?: number;
    resultsPerPage?: number;
    search?: string;
    searchFields?: string;
    sortBy?: RplSortBy;
    sqft?: string[];
    statistics?: string;
    standardStatus?: RplStandardStatus[];
    status?: RplStatus[];
    streetDirection?: string;
    streetName?: string;
    streetNumber?: string;
    style?: string[];
    swimmingPool?: string[];
    type?: RplType[];
    unitNumber?: string;
    updatedOn?: RplDateFormat;
    waterSource?: string[];
    repliersUpdatedOn?: RplDateFormat;
    sewer?: string[];
    state?: string;
    streetSuffix?: string;
    waterfront?: RplYesNo;
    /** Row 62 F3 — confirmed Repliers params (B1 gate). */
    gatedCommunity?: RplYesNo;
    elevator?: RplYesNo;
    newConstruction?: RplYesNo;
    boatDock?: RplYesNo;
    yearBuilt?: string[];
    zip?: string;
    zoning?: string;
    body?: {
        imageSearchItems?: RplImageSearchItem[];
    };
    app_state: RplListingsAppState;
    ['raw.featured']?: string;
    /** Wireframe More Filters 2.0 — verified exact-match raw MLS fields (Sep 14 2026). */
    ['raw.PoolPrivateYN']?: string;
    /** Waterfront Yes/No. waterfront=Y/N is rewritten onto this flag (true/false). */
    ['raw.WaterfrontYN']?: string;
    ['raw.SeniorCommunityYN']?: string;
    ['raw.Levels']?: string;
    ['raw.CustomProperty_MembershipRequiredYN']?: string;
    ['raw.PetsAllowedYN']?: string;
    /** MLS new-construction flag. Named newConstruction=Y is ignored. */
    ['raw.NewConstructionYN']?: string;
    /** For Rent only. Exact MLS value `Furnished`. */
    ['raw.Furnished']?: string;
    ['raw.CustomProperty_CustomFields_HousingOlderPersonsAct']?: string;
    ['raw.View']?: string[];
    ['raw.WaterfrontFeatures']?: string[];
    ['raw.WindowFeatures']?: string[];
    ['raw.ExteriorFeatures']?: string[];
    /** Beaches board storm values (ImpactGlass, CompleteImpactGlass, …). */
    ['raw.CustomProperty_StormProtection']?: string[];
    ['raw.Appliances']?: string[];
    ['raw.InteriorFeatures']?: string[];
    ['raw.CustomProperty_Restrictions']?: string[];
    /** Matrix Total Stories. Exact "1"/"2", or not: exclusions for 3+. */
    ['raw.StoriesTotal']?: string | string[];
    /**
     * F-8: At least one bedroom on the main floor.
     * gte:1 returns 0; search as not:0 and not:null.
     */
    ['raw.MainLevelBedrooms']?: string | string[];
    /** @deprecated Empty on boards 175+177. Rewritten to raw.ListingTerms. */
    ['raw.FinancingTerms']?: string | string[];
    /** F-12: Accepted financing (FHA, VaLoan, …). OR of contains: tokens. */
    ['raw.ListingTerms']?: string | string[];
    /** F-3: Unit entry floor. Min is not: exclusions (gte: returns 0); max is enumerated. */
    ['raw.EntryLevel']?: string | string[];
    /** F-11: Lot feature tokens (CornerLot, CulDeSac, FruitTrees, …). OR of contains: tokens. */
    ['raw.LotFeatures']?: string | string[];
    /** F-11: Sidewalks. Sidewalks on community features. */
    ['raw.CommunityFeatures']?: string | string[];
    /** Pool Bathroom. OutsideBathAccess on the pool feature list. */
    ['raw.PoolFeatures']?: string | string[];
    /** Private Rooftop Terrace. Rooftop on patio and porch features. */
    ['raw.PatioAndPorchFeatures']?: string | string[];
    /** F-15: Pets allowed multi-value (CatsOK, DogsOK). OR of contains: tokens. */
    ['raw.PetsAllowed']?: string | string[];
    /** All Amenities tokens that the amenities parameter cannot match. AND of contains: tokens. */
    ['raw.AssociationAmenities']?: string | string[];
    /** LiveBy location IDs from /locations/autocomplete. */
    locationId?: string[];
}
declare const listingsCountOmittedFields: string[];
export interface RplListingsCountDto extends Omit<RplListingsSearchDto, (typeof listingsCountOmittedFields)[number]> {
}
export declare const listingSearchSchema: joi.ObjectSchema<RplListingsSearchDto>;
export declare const listingCountSchema: joi.ObjectSchema<RplListingsCountDto>;
export interface RplImageSearchItemBase {
    type: string;
    boost: number;
}
export interface RplImageSearchValue extends RplImageSearchItemBase {
    type: 'text';
    value: string;
}
export interface RplImageSearchUrl extends RplImageSearchItemBase {
    type: 'image';
    url: string;
}
export type RplImageSearchItem = RplImageSearchValue | RplImageSearchUrl;
export interface RplListingsSimilarDto {
    boardId?: number[];
    listPriceRange?: number;
    radius?: number;
    sortBy?: RplSimilarSortBy;
    propertyId: string;
    fields?: string;
    app_state: RplListingsAppState;
}
export declare const listingSimilarSchema: joi.ObjectSchema<RplListingsSimilarDto>;
export interface RplListingsLocationsDto {
    area?: string;
    city?: string;
    neighborhood?: string;
    class: RplClass[];
    boardId?: number;
    dropCoordinates: boolean;
    activeCountLimit?: number;
}
export declare const listingsLocationsSchema: joi.ObjectSchema<RplListingsLocationsDto>;
export declare const listingsSingleSchema: joi.ObjectSchema<RplListingsSingleDto>;
export interface RplListingsSingleDto {
    mlsNumber?: string;
    boardId?: number;
    fields?: string;
    locations?: boolean;
    locationsSource?: string;
    locationsType?: string[];
    app_state?: RplListingsAppState;
}
export declare const nlpSchema: joi.ObjectSchema<RplNlpDto>;
export interface RplNlpDto {
    prompt: string;
    nlpId?: string;
    listings?: boolean;
    fields?: string;
    nlpVersion?: string;
    state?: {
        user: Record<string, unknown>;
    };
}
export {};
//# sourceMappingURL=listings.d.ts.map