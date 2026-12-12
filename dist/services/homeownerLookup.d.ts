/**
 * "Homeowner (Public Record)" — Zillow-parity action tag.
 *
 * When a lead submits the home value estimate form, we look up the entered
 * address in the county property appraiser's public parcel data and apply the
 * tag ONLY when the owner name on record matches the lead's name exactly
 * (normalized: case/punctuation-insensitive LAST+FIRST token sequence).
 * No match, partial match, trust/LLC ownership, unsupported county, or any
 * lookup failure → no tag. No predictions, no guessing.
 *
 * Data sources (both public, no key, verified 2026-10-26):
 * - Palm Beach County PAO ArcGIS (county-hosted, live):
 *   gis.pbcgov.org/.../Parcels/PARCEL_INFO/FeatureServer/4
 *   Owner format: "ORELLANA JUAN J" (LAST FIRST M), co-owner in OWNER_NAME2.
 * - Broward County GIS hosted tax roll (official bcgisdata_BCGIS, roll cadence):
 *   services.arcgis.com/JMAJrTsHNLrSsWf5/.../QAlertBCPA_Parcel_TaxRoll/FeatureServer/3
 *   Owner format: "ALBOUCREK,MICHAEL J & STACIE L" (LAST,FIRST).
 *   NOTE: SITUS_CITY holds the state ('FL'); city is matched via SITUS_ZIP_CODE.
 */
export declare const HOMEOWNER_TAG = "Homeowner (Public Record)";
export type County = 'broward' | 'palm_beach';
export declare function countyForZip(zip?: string): County | null;
export declare function normalizeStreetName(name?: string): string;
export declare function buildWhere(county: County, streetNumber: string, streetName: string): string | null;
/**
 * Normalized exact match: the owner record must contain the lead's
 * LAST...FIRST tokens as a contiguous sequence (trailing middle initials,
 * suffixes, and spouse names are allowed). Trusts/entities never match.
 * Nicknames ("Bill" vs "WILLIAM") do not match.
 */
export declare function ownerNameMatches(ownerName: string | null | undefined, firstName?: string, lastName?: string): boolean;
export type HomeownerMatch = {
    county: County;
    folio: string;
    ownerName: string;
};
export type FetchJson = (url: string) => Promise<any>;
/**
 * Resolve the entered address to the owner name on the county record.
 * Returns null on no match, unsupported county, multiple/no parcels, or
 * lookup failure is left to the caller (fetchJson throws).
 */
export declare function lookupHomeowner(input: {
    firstName?: string;
    lastName?: string;
    streetNumber?: string;
    streetName?: string;
    zip?: string;
}, fetchJson?: FetchJson): Promise<HomeownerMatch | null>;
/**
 * Post-estimate-form hook. Fire-and-forget — never blocks or fails the lead
 * submission. Tag delivery goes through trackLeadActivitySafe, so SureSend
 * failures land in the failed_leads retry queue. Lookup failures (county
 * endpoint down) only log — no data means no tag.
 */
export declare function applyHomeownerTagIfMatched(lead: {
    email?: string;
    firstName?: string;
    lastName?: string;
    name?: string;
    propertyAddress?: string;
    customFields?: Record<string, string | number | boolean>;
}): Promise<void>;
//# sourceMappingURL=homeownerLookup.d.ts.map