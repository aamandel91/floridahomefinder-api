export var RplAggregates;
(function (RplAggregates) {
    RplAggregates["class"] = "class";
    RplAggregates["status"] = "status";
    RplAggregates["lastStatus"] = "lastStatus";
    RplAggregates["type"] = "type";
    RplAggregates["address.area"] = "address.area";
    RplAggregates["address.city"] = "address.city";
    RplAggregates["address.neighborhood"] = "address.neighborhood";
    RplAggregates["details.propertyType"] = "details.propertyType";
    RplAggregates["details.style"] = "details.style";
    RplAggregates["detail.numBedrooms"] = "detail.numBedrooms";
    RplAggregates["details.numBathrooms"] = "details.numBathrooms";
    RplAggregates["permissions.displayPublic"] = "permissions.displayPublic";
    RplAggregates["details.businessType"] = "details.businessType";
    RplAggregates["details.businessSubType"] = "details.businessSubType";
    RplAggregates["details.basement1"] = "details.basement1";
    RplAggregates["details.basement2"] = "details.basement2";
    RplAggregates["details.garage"] = "details.garage";
    RplAggregates["details.den"] = "details.den";
    RplAggregates["details.sewer"] = "details.sewer";
    RplAggregates["details.waterSource"] = "details.waterSource";
    RplAggregates["details.heating"] = "details.heating";
    RplAggregates["details.swimmingPool"] = "details.swimmingPool";
    RplAggregates["details.yearBuilt"] = "details.yearBuilt";
    RplAggregates["details.exteriorConstruction"] = "details.exteriorConstruction";
    RplAggregates["details.sqft"] = "details.sqft";
    RplAggregates["details.balcony"] = "details.balcony";
    RplAggregates["condominium.locker"] = "condominium.locker";
    RplAggregates["details.driveway"] = "details.driveway";
    RplAggregates["map"] = "map";
    RplAggregates["address.zip"] = "address.zip";
})(RplAggregates || (RplAggregates = {}));
export const RplDateFormatter = 'YYYY-MM-DD';
export var RplYesNo;
(function (RplYesNo) {
    RplYesNo["Y"] = "Y";
    RplYesNo["N"] = "N";
})(RplYesNo || (RplYesNo = {}));
export var RplClass;
(function (RplClass) {
    RplClass["condo"] = "condo";
    RplClass["residential"] = "residential";
    RplClass["commercial"] = "commercial";
})(RplClass || (RplClass = {}));
export var RplListingClass;
(function (RplListingClass) {
    RplListingClass["ResidentialProperty"] = "ResidentialProperty";
    RplListingClass["CondoProperty"] = "CondoProperty";
    RplListingClass["CommercialProperty"] = "CommercialProperty";
})(RplListingClass || (RplListingClass = {}));
export var RplLastStatus;
(function (RplLastStatus) {
    RplLastStatus["Sus"] = "Sus";
    RplLastStatus["Exp"] = "Exp";
    RplLastStatus["Sld"] = "Sld";
    RplLastStatus["Ter"] = "Ter";
    RplLastStatus["Dft"] = "Dft";
    RplLastStatus["Lsd"] = "Lsd";
    RplLastStatus["Sc"] = "Sc";
    RplLastStatus["Sce"] = "Sce";
    RplLastStatus["Lc"] = "Lc";
    RplLastStatus["Pc"] = "Pc";
    RplLastStatus["Ext"] = "Ext";
    RplLastStatus["New"] = "New";
})(RplLastStatus || (RplLastStatus = {}));
/**
 * RESO-standard listing status values returned by the Repliers API.
 * Use these instead of the legacy RplStatus+RplLastStatus combination.
 * Docs: https://help.repliers.com/en/article/filtering-listings-by-status-16fc4yd/
 */
export var RplStandardStatus;
(function (RplStandardStatus) {
    RplStandardStatus["Active"] = "Active";
    RplStandardStatus["ActiveUnderContract"] = "Active Under Contract";
    RplStandardStatus["Canceled"] = "Canceled";
    RplStandardStatus["Closed"] = "Closed";
    RplStandardStatus["ComingSoon"] = "Coming Soon";
    RplStandardStatus["Delete"] = "Delete";
    RplStandardStatus["Expired"] = "Expired";
    RplStandardStatus["Hold"] = "Hold";
    RplStandardStatus["Incomplete"] = "Incomplete";
    RplStandardStatus["Pending"] = "Pending";
    RplStandardStatus["Withdrawn"] = "Withdrawn";
})(RplStandardStatus || (RplStandardStatus = {}));
export var RplOperator;
(function (RplOperator) {
    RplOperator["AND"] = "AND";
    RplOperator["OR"] = "OR";
})(RplOperator || (RplOperator = {}));
/**
 * Per-field containment logic for repeated contains:/notContains: values.
 * Example: `and:raw.InteriorFeatures` requires every contains: token on that field.
 * Global AND/OR (RplOperator) still controls logic between different parameters.
 */
export const RPL_FIELD_OPERATOR_RE = /^(and|or):.+$/i;
/**
 * @openapi
 *  components:
 *     schemas:
 *        RplSimilarSortBy:
 *           type: string
 *           enum: [updatedOnDesc, updatedOnAsc, createdOnAsc, createdOnDesc]
 */
export var RplSimilarSortBy;
(function (RplSimilarSortBy) {
    RplSimilarSortBy["updatedOnDesc"] = "updatedOnDesc";
    RplSimilarSortBy["updatedOnAsc"] = "updatedOnAsc";
    RplSimilarSortBy["createdOnAsc"] = "createdOnAsc";
    RplSimilarSortBy["createdOnDesc"] = "createdOnDesc";
})(RplSimilarSortBy || (RplSimilarSortBy = {}));
export var RplSortBy;
(function (RplSortBy) {
    RplSortBy["createdOnDesc"] = "createdOnDesc";
    RplSortBy["updatedOnDesc"] = "updatedOnDesc";
    RplSortBy["createdOnAsc"] = "createdOnAsc";
    RplSortBy["distanceAsc"] = "distanceAsc";
    RplSortBy["distanceDesc"] = "distanceDesc";
    RplSortBy["updatedOnAsc"] = "updatedOnAsc";
    RplSortBy["soldDateAsc"] = "soldDateAsc";
    RplSortBy["soldDateDesc"] = "soldDateDesc";
    RplSortBy["soldPriceAsc"] = "soldPriceAsc";
    RplSortBy["soldPriceDesc"] = "soldPriceDesc";
    RplSortBy["sqftAsc"] = "sqftAsc";
    RplSortBy["sqftDesc"] = "sqftDesc";
    RplSortBy["listPriceAsc"] = "listPriceAsc";
    RplSortBy["listPriceDesc"] = "listPriceDesc";
    RplSortBy["bedsAsc"] = "bedsAsc";
    RplSortBy["bedsDesc"] = "bedsDesc";
    RplSortBy["bathsDesc"] = "bathsDesc";
    RplSortBy["bathsAsc"] = "bathsAsc";
    RplSortBy["yearBuiltDesc"] = "yearBuiltDesc";
    RplSortBy["yearBuiltAsc"] = "yearBuiltAsc";
    RplSortBy["random"] = "random";
    RplSortBy["statusAscListDateAsc"] = "statusAscListDateAsc";
    RplSortBy["statusAscListDateDesc"] = "statusAscListDateDesc";
    RplSortBy["statusAscListPriceAsc"] = "statusAscListPriceAsc";
    RplSortBy["statusAscListPriceDesc"] = "statusAscListPriceDesc";
    RplSortBy["qualityAsc"] = "qualityAsc";
    RplSortBy["qualityDesc"] = "qualityDesc";
})(RplSortBy || (RplSortBy = {}));
export var RplStatistics;
(function (RplStatistics) {
    RplStatistics["avg-daysOnMarket"] = "avg-daysOnMarket";
    RplStatistics["sum-daysOnMarket"] = "sum-daysOnMarket";
    RplStatistics["min-daysOnMarket"] = "min-daysOnMarket";
    RplStatistics["max-daysOnMarket"] = "max-daysOnMarket";
    RplStatistics["avg-listPrice"] = "avg-listPrice";
    RplStatistics["sum-listPrice"] = "sum-listPrice";
    RplStatistics["min-listPrice"] = "min-listPrice";
    RplStatistics["max-listPrice"] = "max-listPrice";
    RplStatistics["avg-soldPrice"] = "avg-soldPrice";
    RplStatistics["sum-soldPrice"] = "sum-soldPrice";
    RplStatistics["min-soldPrice"] = "min-soldPrice";
    RplStatistics["max-soldPrice"] = "max-soldPrice";
    RplStatistics["cnt-new"] = "cnt-new";
    RplStatistics["cnt-closed"] = "cnt-closed";
    RplStatistics["med-listPrice"] = "med-listPrice";
    RplStatistics["med-soldPrice"] = "med-soldPrice";
    RplStatistics["med-daysOnMarket"] = "med-daysOnMarket";
    RplStatistics["sd-listPrice"] = "sd-listPrice";
    RplStatistics["sd-soldPrice"] = "sd-soldPrice";
    RplStatistics["sd-daysOnMarket"] = "sd-daysOnMarket";
    RplStatistics["avg-priceSqft"] = "avg-priceSqft";
    RplStatistics["grp-mth"] = "grp-mth";
    RplStatistics["grp-yr"] = "grp-yr";
})(RplStatistics || (RplStatistics = {}));
export var RplStatus;
(function (RplStatus) {
    RplStatus["A"] = "A";
    RplStatus["U"] = "U";
})(RplStatus || (RplStatus = {}));
export var RplType;
(function (RplType) {
    RplType["Sale"] = "sale";
    RplType["Lease"] = "lease";
})(RplType || (RplType = {}));
//# sourceMappingURL=repliers.js.map