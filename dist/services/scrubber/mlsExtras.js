/**
 * Buyer-safe RESO extras — mirrors frontend `utils/dataMapper/mlsExtras.ts`.
 *
 * Repliers `raw` includes MLS-private fields (owner name, private remarks,
 * showing instructions, security remarks, ListAgent*). Those must never leave
 * this process in an HTTP response. We allowlist public keys into `mlsExtras`
 * and drop `raw`.
 */
/** §0D / PDP §4.6 / Rules 20.3.1 & 21.15c — never expose to the browser. */
export const PRIVATE_MLS_KEYS_EXACT = [
    'OwnerName',
    'PrivateRemarks',
    'ShowingInstructions',
    'SecurityRemarks',
];
export const PRIVATE_MLS_KEY_PREFIXES = ['ListAgent', 'ListOffice'];
/**
 * Flood-zone custom field used by PDP-13. Kept alone under `raw` when present
 * so the dedicated flood-zone fetch still works without shipping the full blob.
 */
const FLOOD_ZONE_RAW_KEY = 'CustomProperty_CustomFields_FloodZone';
/** Keep in sync with frontend `ALLOWED_MLS_EXTRA_KEYS`. */
const ALLOWED = new Set([
    'AccessibilityFeatures',
    'Appliances',
    'ArchitecturalStyle',
    'AssociationAmenities',
    'AssociationFee',
    'AssociationFeeFrequency',
    'AssociationFeeIncludes',
    'AssociationName',
    'AssociationPhone',
    'AssociationYN',
    'AttachedGarageYN',
    'AvailabilityDate',
    'BathroomsFull',
    'BathroomsHalf',
    'BathroomsTotalInteger',
    'BedroomsTotal',
    'BuilderModel',
    'BuilderName',
    'BuildingAreaSource',
    'BuildingAreaTotal',
    'CarportYN',
    'CommonInterest',
    'CommunityFeatures',
    'ConstructionMaterials',
    'Cooling',
    'CoolingYN',
    'CoveredSpaces',
    'CumulativeDaysOnMarket',
    'CustomProperty_AdditionalFeeYN',
    'CustomProperty_ComplexName',
    'CustomProperty_CustomFields_HousingOlderPersonsAct',
    'CustomProperty_CustomFields_LeaseTimesPerYear',
    'CustomProperty_CustomFields_RoomsDescription',
    'CustomProperty_CustomFields_TypeofAssociation',
    'CustomProperty_DevelopmentName',
    'CustomProperty_GuestHouseYN',
    'CustomProperty_MembershipRequiredYN',
    'CustomProperty_Restrictions',
    'CustomProperty_StormProtection',
    'CustomProperty_UnitLocation',
    'CustomProperty_MilestoneInspection',
    'CustomProperty_MilestoneInspectionYN',
    'DelayedMarketingYN',
    'DirectionFaces',
    'DoorFeatures',
    'Electric',
    'ElementarySchool',
    'EntryLevel',
    'ExistingLeaseType',
    'ExteriorFeatures',
    'Fencing',
    'FireplaceFeatures',
    'FireplaceYN',
    'Flooring',
    'FoundationDetails',
    'Furnished',
    'GarageSpaces',
    'GarageYN',
    'GreenEnergyEfficient',
    'Heating',
    'HeatingYN',
    'HighSchool',
    'InteriorFeatures',
    'InternetAddressDisplayYN',
    'InternetAutomatedValuationDisplayYN',
    'InternetEntireListingDisplayYN',
    'LaundryFeatures',
    'LeaseAmount',
    'LeaseAmountFrequency',
    'LeaseAssignableYN',
    'LeaseConsideredYN',
    'LeaseTerm',
    'Levels',
    'ListAOR',
    'ListingAgreement',
    'ListingContractDate',
    'ListingId',
    'ListingService',
    'ListingTerms',
    'LivingArea',
    'LivingAreaSource',
    'LotFeatures',
    'LotSizeAcres',
    'LotSizeArea',
    'LotSizeSquareFeet',
    'MainLevelBathrooms',
    'MainLevelBedrooms',
    'MiddleOrJuniorSchool',
    'MilestoneInspection',
    'MilestoneInspectionYN',
    'MLSAreaMajor',
    'MLSAreaMinor',
    'NewConstructionYN',
    'OccupantType',
    'OpenParkingSpaces',
    'OpenParkingYN',
    'OtherEquipment',
    'OtherStructures',
    'OwnerPays',
    'ParcelNumber',
    'ParkingFeatures',
    'ParkingTotal',
    'PatioAndPorchFeatures',
    'PetsAllowed',
    'PetsAllowedYN',
    'PoolFeatures',
    'PoolPrivateYN',
    'Possession',
    'PropertyAttachedYN',
    'PropertyCondition',
    'PropertySubType',
    'RentIncludes',
    'RoadFrontageType',
    'RoadResponsibility',
    'RoadSurfaceType',
    'Roof',
    'RoomsTotal',
    'RoomType',
    'SecurityFeatures',
    'SeniorCommunityYN',
    'Sewer',
    'SpaFeatures',
    'SpaYN',
    'SpecialListingConditions',
    'Stories',
    'StoriesTotal',
    'StructureType',
    'SubdivisionName',
    'TaxAnnualAmount',
    'TaxLegalDescription',
    'TaxYear',
    'TenantPays',
    'UniversalParcelId',
    'Utilities',
    'View',
    'VirtualTourURLBranded',
    'VirtualTourURLUnbranded',
    'WaterBodyName',
    'WaterSource',
    'WaterfrontFeatures',
    'WaterfrontYN',
    'WindowFeatures',
    'YearBuilt',
    'YearBuiltDetails',
    'YearRoof',
    'Zoning',
    'ZoningDescription',
]);
export function isBlockedMlsKey(key) {
    if (PRIVATE_MLS_KEYS_EXACT.includes(key))
        return true;
    return PRIVATE_MLS_KEY_PREFIXES.some((prefix) => key.startsWith(prefix));
}
/**
 * Item 44 — never forward bare `raw` (or confidential `raw.*`) to Repliers.
 * Unknown / private raw keys are dropped; a bare `raw` token is replaced with
 * every allowlisted `raw.*` key.
 */
export function sanitizeRepliersFieldsParam(fields) {
    if (fields == null)
        return null;
    const trimmed = fields.trim();
    if (!trimmed)
        return null;
    const parts = trimmed.split(',').map((p) => p.trim()).filter(Boolean);
    const out = [];
    let replaceBareRaw = false;
    for (const part of parts) {
        if (part === 'raw') {
            replaceBareRaw = true;
            continue;
        }
        if (part.startsWith('raw.')) {
            const key = part.slice(4);
            if (key === FLOOD_ZONE_RAW_KEY || ALLOWED.has(key)) {
                if (!out.includes(part))
                    out.push(part);
            }
            continue;
        }
        if (!out.includes(part))
            out.push(part);
    }
    if (replaceBareRaw) {
        for (const key of ALLOWED) {
            const field = `raw.${key}`;
            if (!out.includes(field))
                out.push(field);
        }
    }
    return out.join(',');
}
export function pickMlsExtras(raw) {
    if (!raw)
        return {};
    const out = {};
    for (const [key, value] of Object.entries(raw)) {
        if (isBlockedMlsKey(key))
            continue;
        if (!ALLOWED.has(key))
            continue;
        if (value === null || value === undefined)
            continue;
        const s = String(value).trim();
        if (!s)
            continue;
        out[key] = s;
    }
    return out;
}
/**
 * Replace `raw` with allowlisted `mlsExtras` on a listing (and nested
 * history/comparables). Private MLS keys never survive this pass.
 */
export function scrubListingRaw(listing) {
    if (listing.raw && typeof listing.raw === 'object') {
        listing.mlsExtras = {
            ...(listing.mlsExtras || {}),
            ...pickMlsExtras(listing.raw),
        };
        const flood = listing.raw[FLOOD_ZONE_RAW_KEY];
        delete listing.raw;
        if (flood !== null && flood !== undefined && String(flood).trim()) {
            listing.raw = { [FLOOD_ZONE_RAW_KEY]: String(flood).trim() };
        }
    }
    if (Array.isArray(listing.history)) {
        listing.history = listing.history.map((item) => scrubListingRaw(item));
    }
    if (Array.isArray(listing.comparables)) {
        listing.comparables = listing.comparables.map((item) => scrubListingRaw(item));
    }
    return listing;
}
//# sourceMappingURL=mlsExtras.js.map