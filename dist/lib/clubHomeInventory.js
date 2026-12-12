/**
 * Club pages show for-sale homes only: MLS `ResidentialProperty` and
 * `CondoProperty`. Commercial, land, and other classes are excluded from the
 * Repliers request and from post-filters so counts/stats match the grid.
 */
export const CLUB_MLS_HOME_CLASSES = ['ResidentialProperty', 'CondoProperty'];
/** Values accepted by Repliers `class` search param (maps to MLS home classes). */
export const CLUB_REPLIERS_HOME_CLASSES = ['residential', 'condo'];
const REPLIERS_CLASS_BY_MLS = {
    ResidentialProperty: 'residential',
    CondoProperty: 'condo',
    residential: 'residential',
    condo: 'condo',
};
export function isClubHomeListing(listing) {
    const row = listing;
    const cls = String(row.class ?? '').trim();
    return CLUB_MLS_HOME_CLASSES.includes(cls);
}
function normalizeRepliersClasses(values) {
    const allowed = new Set(CLUB_REPLIERS_HOME_CLASSES);
    const out = new Set();
    for (const raw of values) {
        const mapped = REPLIERS_CLASS_BY_MLS[raw] ?? raw;
        if (allowed.has(mapped))
            out.add(mapped);
    }
    return out.size ? [...out] : [...CLUB_REPLIERS_HOME_CLASSES];
}
/**
 * Repliers `class` filter for club sale inventory. Home-type UI may narrow
 * to houses (`residential`) or condos (`condo`) via `listingType`.
 */
export function clubSaleRepliersClasses(filters) {
    const listingType = filters.listingType;
    if (listingType === 'residential')
        return ['residential'];
    if (listingType === 'condo')
        return ['condo'];
    const explicit = filters.class;
    if (explicit?.length)
        return normalizeRepliersClasses(explicit.map(String));
    return [...CLUB_REPLIERS_HOME_CLASSES];
}
/** Sale tabs: force residential + condo at the API. Rent leaves class untouched. */
export function withClubSaleHomeClassFilters(filters) {
    if (filters.listingStatus === 'rent')
        return filters;
    return {
        ...filters,
        class: clubSaleRepliersClasses(filters),
    };
}
//# sourceMappingURL=clubHomeInventory.js.map