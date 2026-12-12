export declare enum RplAggregates {
    class = "class",
    status = "status",
    lastStatus = "lastStatus",
    type = "type",
    'address.area' = "address.area",
    'address.city' = "address.city",
    'address.neighborhood' = "address.neighborhood",
    'details.propertyType' = "details.propertyType",
    'details.style' = "details.style",
    'detail.numBedrooms' = "detail.numBedrooms",
    'details.numBathrooms' = "details.numBathrooms",
    'permissions.displayPublic' = "permissions.displayPublic",
    'details.businessType' = "details.businessType",
    'details.businessSubType' = "details.businessSubType",
    'details.basement1' = "details.basement1",
    'details.basement2' = "details.basement2",
    'details.garage' = "details.garage",
    'details.den' = "details.den",
    'details.sewer' = "details.sewer",
    'details.waterSource' = "details.waterSource",
    'details.heating' = "details.heating",
    'details.swimmingPool' = "details.swimmingPool",
    'details.yearBuilt' = "details.yearBuilt",
    'details.exteriorConstruction' = "details.exteriorConstruction",
    'details.sqft' = "details.sqft",
    'details.balcony' = "details.balcony",
    'condominium.locker' = "condominium.locker",
    'details.driveway' = "details.driveway",
    map = "map",
    'address.zip' = "address.zip"
}
export type RplDateFormat = `${number}-${number}-${number}`;
export type RplMonthFormat = `${number}-${number}`;
export type RplYearFormat = `${number}`;
export declare const RplDateFormatter = "YYYY-MM-DD";
export declare enum RplYesNo {
    Y = "Y",
    N = "N"
}
export declare enum RplClass {
    condo = "condo",
    residential = "residential",
    commercial = "commercial"
}
export declare enum RplListingClass {
    ResidentialProperty = "ResidentialProperty",
    CondoProperty = "CondoProperty",
    CommercialProperty = "CommercialProperty"
}
export declare enum RplLastStatus {
    Sus = "Sus",
    Exp = "Exp",
    Sld = "Sld",
    Ter = "Ter",
    Dft = "Dft",
    Lsd = "Lsd",
    Sc = "Sc",
    Sce = "Sce",
    Lc = "Lc",
    Pc = "Pc",
    Ext = "Ext",
    New = "New"
}
/**
 * RESO-standard listing status values returned by the Repliers API.
 * Use these instead of the legacy RplStatus+RplLastStatus combination.
 * Docs: https://help.repliers.com/en/article/filtering-listings-by-status-16fc4yd/
 */
export declare enum RplStandardStatus {
    Active = "Active",
    ActiveUnderContract = "Active Under Contract",
    Canceled = "Canceled",
    Closed = "Closed",
    ComingSoon = "Coming Soon",
    Delete = "Delete",
    Expired = "Expired",
    Hold = "Hold",
    Incomplete = "Incomplete",
    Pending = "Pending",
    Withdrawn = "Withdrawn"
}
export declare enum RplOperator {
    AND = "AND",
    OR = "OR"
}
/**
 * Per-field containment logic for repeated contains:/notContains: values.
 * Example: `and:raw.InteriorFeatures` requires every contains: token on that field.
 * Global AND/OR (RplOperator) still controls logic between different parameters.
 */
export declare const RPL_FIELD_OPERATOR_RE: RegExp;
/**
 * @openapi
 *  components:
 *     schemas:
 *        RplSimilarSortBy:
 *           type: string
 *           enum: [updatedOnDesc, updatedOnAsc, createdOnAsc, createdOnDesc]
 */
export declare enum RplSimilarSortBy {
    'updatedOnDesc' = "updatedOnDesc",
    'updatedOnAsc' = "updatedOnAsc",
    'createdOnAsc' = "createdOnAsc",
    'createdOnDesc' = "createdOnDesc"
}
export declare enum RplSortBy {
    'createdOnDesc' = "createdOnDesc",
    'updatedOnDesc' = "updatedOnDesc",
    'createdOnAsc' = "createdOnAsc",
    'distanceAsc' = "distanceAsc",
    'distanceDesc' = "distanceDesc",
    'updatedOnAsc' = "updatedOnAsc",
    'soldDateAsc' = "soldDateAsc",
    'soldDateDesc' = "soldDateDesc",
    'soldPriceAsc' = "soldPriceAsc",
    'soldPriceDesc' = "soldPriceDesc",
    'sqftAsc' = "sqftAsc",
    'sqftDesc' = "sqftDesc",
    'listPriceAsc' = "listPriceAsc",
    'listPriceDesc' = "listPriceDesc",
    'bedsAsc' = "bedsAsc",
    'bedsDesc' = "bedsDesc",
    'bathsDesc' = "bathsDesc",
    'bathsAsc' = "bathsAsc",
    'yearBuiltDesc' = "yearBuiltDesc",
    'yearBuiltAsc' = "yearBuiltAsc",
    'random' = "random",
    statusAscListDateAsc = "statusAscListDateAsc",
    statusAscListDateDesc = "statusAscListDateDesc",
    statusAscListPriceAsc = "statusAscListPriceAsc",
    statusAscListPriceDesc = "statusAscListPriceDesc",
    qualityAsc = "qualityAsc",
    qualityDesc = "qualityDesc"
}
export declare enum RplStatistics {
    'avg-daysOnMarket' = "avg-daysOnMarket",
    'sum-daysOnMarket' = "sum-daysOnMarket",
    'min-daysOnMarket' = "min-daysOnMarket",
    'max-daysOnMarket' = "max-daysOnMarket",
    'avg-listPrice' = "avg-listPrice",
    'sum-listPrice' = "sum-listPrice",
    'min-listPrice' = "min-listPrice",
    'max-listPrice' = "max-listPrice",
    'avg-soldPrice' = "avg-soldPrice",
    'sum-soldPrice' = "sum-soldPrice",
    'min-soldPrice' = "min-soldPrice",
    'max-soldPrice' = "max-soldPrice",
    'cnt-new' = "cnt-new",
    'cnt-closed' = "cnt-closed",
    'med-listPrice' = "med-listPrice",
    'med-soldPrice' = "med-soldPrice",
    'med-daysOnMarket' = "med-daysOnMarket",
    'sd-listPrice' = "sd-listPrice",
    'sd-soldPrice' = "sd-soldPrice",
    'sd-daysOnMarket' = "sd-daysOnMarket",
    'avg-priceSqft' = "avg-priceSqft",
    'grp-mth' = "grp-mth",
    'grp-yr' = "grp-yr"
}
export declare enum RplStatus {
    A = "A",
    U = "U"
}
export declare enum RplType {
    Sale = "sale",
    Lease = "lease"
}
export type Optional<T, K extends keyof T> = Pick<Partial<T>, K> & Omit<T, K>;
//# sourceMappingURL=repliers.d.ts.map