/**
 * Buyer-safe RESO extras — mirrors frontend `utils/dataMapper/mlsExtras.ts`.
 *
 * Repliers `raw` includes MLS-private fields (owner name, private remarks,
 * showing instructions, security remarks, ListAgent*). Those must never leave
 * this process in an HTTP response. We allowlist public keys into `mlsExtras`
 * and drop `raw`.
 */
/** §0D / PDP §4.6 / Rules 20.3.1 & 21.15c — never expose to the browser. */
export declare const PRIVATE_MLS_KEYS_EXACT: readonly ["OwnerName", "PrivateRemarks", "ShowingInstructions", "SecurityRemarks"];
export declare const PRIVATE_MLS_KEY_PREFIXES: readonly ["ListAgent", "ListOffice"];
export declare function isBlockedMlsKey(key: string): boolean;
/**
 * Item 44 — never forward bare `raw` (or confidential `raw.*`) to Repliers.
 * Unknown / private raw keys are dropped; a bare `raw` token is replaced with
 * every allowlisted `raw.*` key.
 */
export declare function sanitizeRepliersFieldsParam(fields: string | null | undefined): string | null;
export declare function pickMlsExtras(raw?: Record<string, unknown>): Record<string, string>;
type ListingWithRaw = {
    raw?: Record<string, unknown>;
    mlsExtras?: Record<string, string>;
    history?: ListingWithRaw[];
    comparables?: ListingWithRaw[];
};
/**
 * Replace `raw` with allowlisted `mlsExtras` on a listing (and nested
 * history/comparables). Private MLS keys never survive this pass.
 */
export declare function scrubListingRaw<T extends ListingWithRaw>(listing: T): T;
export {};
//# sourceMappingURL=mlsExtras.d.ts.map