/**
 * Subtype definitions mirrored from frontend/src/configs/defaults/page-generation.ts.
 *
 * The backend can't import from the Next.js source tree, so these are maintained
 * in sync manually. Each entry must exactly match the frontend config so that
 * Repliers filter params produce the same counts on both sides.
 */
/**
 * Build Repliers search query params from a subtype config.
 * Mirrors buildSubTypeFilters() in frontend/src/services/pageGeneration.ts.
 *
 * Exception A: never filter condo/residential by MLS class — Florida MLS labels
 * many HOA SFH as class "Condo". Use details.style (+ type=sale) instead.
 */
export function buildSubTypeFilters(subType) {
    const params = {};
    switch (subType.filterType) {
        case 'rental':
            params.type = 'lease';
            break;
        case 'land':
            params.class = 'commercial';
            params.propertyType = 'Land';
            break;
        default:
            // Sale subtypes — explicit type so lease inventory is never counted.
            params.type = 'sale';
    }
    if (subType.style)
        params.style = Array.isArray(subType.style) ? subType.style : [subType.style];
    if (subType.minPrice)
        params.minPrice = subType.minPrice;
    if (subType.waterfront)
        params.waterfront = subType.waterfront;
    if (subType.swimmingPool)
        params.swimmingPool = subType.swimmingPool;
    if (subType.search)
        params.search = subType.search;
    if (subType.minLotSizeSqft)
        params.minLotSizeSqft = subType.minLotSizeSqft;
    if (subType.lastStatus)
        params.lastStatus = subType.lastStatus;
    return params;
}
/**
 * All subtype definitions — kept in sync with the frontend.
 * Pre-calculated counts for each of these are stored in City.subTypeCounts.
 */
export const allSubTypes = [
    {
        slug: 'single-family-homes',
        label: 'Single Family Homes',
        filterType: 'residential',
        style: 'Single Family Residence',
    },
    {
        slug: 'condos',
        label: 'Condos',
        filterType: 'condo',
        style: ['Condominium', 'Apartment', 'Stock Cooperative'],
    },
    {
        slug: 'townhomes',
        label: 'Townhomes',
        filterType: 'residential',
        style: 'Townhouse',
    },
    {
        slug: 'multi-family',
        label: 'Multi-Family Homes',
        filterType: 'residential',
        style: ['Multi Family', 'Duplex', 'Triplex', 'Quadruplex'],
    },
    {
        slug: 'luxury',
        label: 'Luxury Homes',
        filterType: 'residential',
        minPrice: 1000000,
    },
    {
        slug: 'waterfront',
        label: 'Waterfront Homes',
        filterType: 'residential',
        waterfront: 'Y',
    },
    {
        slug: 'pool-homes',
        label: 'Pool Homes',
        filterType: 'residential',
        swimmingPool: ['Y'],
    },
    {
        slug: 'new-construction',
        label: 'New Construction',
        filterType: 'residential',
        search: 'new construction',
    },
    {
        slug: '55-plus',
        label: '55+ Communities',
        filterType: 'residential',
        search: '55+',
    },
    {
        slug: 'gated-communities',
        label: 'Gated Communities',
        filterType: 'residential',
        search: 'gated',
    },
    {
        slug: 'no-hoa',
        label: 'No HOA Homes',
        filterType: 'residential',
        search: 'no hoa',
    },
    {
        slug: 'ocean-access',
        label: 'Ocean Access Homes',
        filterType: 'residential',
        search: 'ocean access',
    },
    {
        slug: 'country-club',
        label: 'Country Club Homes',
        filterType: 'residential',
        search: 'country club',
    },
    {
        slug: 'one-story',
        label: '1 Story Homes',
        filterType: 'residential',
        search: '1 story',
    },
    {
        slug: 'two-story',
        label: '2 Story Homes',
        filterType: 'residential',
        search: '2 story',
    },
    {
        slug: 'foreclosures',
        label: 'Foreclosures',
        filterType: 'residential',
        lastStatus: 'Lc',
    },
    {
        slug: 'one-acre-plus',
        label: '1+ Acre Properties',
        filterType: 'residential',
        minLotSizeSqft: 43560,
    },
    {
        slug: 'fha-approved',
        label: 'FHA Approved',
        filterType: 'condo',
        search: 'fha',
    },
    {
        slug: 'va-approved',
        label: 'VA Approved',
        filterType: 'residential',
        search: 'va approved',
    },
    {
        slug: 'pet-friendly-condos',
        label: 'Pet Friendly Condos',
        filterType: 'condo',
        search: 'pet',
    },
    { slug: 'rentals', label: 'Rentals', filterType: 'rental' },
    { slug: 'land', label: 'Lots & Land', filterType: 'land' },
];
//# sourceMappingURL=subTypes.js.map