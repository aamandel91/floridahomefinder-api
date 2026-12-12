/**
 * Club pages show for-sale homes only: MLS `ResidentialProperty` and
 * `CondoProperty`. Commercial, land, and other classes are excluded from the
 * Repliers request and from post-filters so counts/stats match the grid.
 */
export declare const CLUB_MLS_HOME_CLASSES: readonly ["ResidentialProperty", "CondoProperty"];
/** Values accepted by Repliers `class` search param (maps to MLS home classes). */
export declare const CLUB_REPLIERS_HOME_CLASSES: readonly ["residential", "condo"];
export declare function isClubHomeListing(listing: unknown): boolean;
/**
 * Repliers `class` filter for club sale inventory. Home-type UI may narrow
 * to houses (`residential`) or condos (`condo`) via `listingType`.
 */
export declare function clubSaleRepliersClasses(filters: Record<string, unknown>): string[];
/** Sale tabs: force residential + condo at the API. Rent leaves class untouched. */
export declare function withClubSaleHomeClassFilters<T extends Record<string, unknown>>(filters: T): T;
//# sourceMappingURL=clubHomeInventory.d.ts.map