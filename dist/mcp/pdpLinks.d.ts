/**
 * PDP (property detail page) link builders — backend port of
 * frontend/src/utils/propertyUrls.ts + streetAddressParts.ts.
 *
 * Keep in sync with the frontend: slugs generated here must match the
 * canonical /homes/… URLs the Next.js PDP resolves, otherwise the links
 * Claude hands out 404.
 *
 * Canonical format:  /homes/{street}-{city}-{state2}-{zip5}
 *   street = number + directionPrefix + name + suffix + unit (unit last)
 * Legacy format:     /listing/{street}-{city}-{state}-{zip}-{mlsNumber}
 * Direct format:     /listing/{mlsNumber}
 */
export interface StreetAddressParts {
    streetName?: string;
    streetSuffix?: string;
    streetDirection?: string;
    streetDirectionPrefix?: string;
    unitNumber?: string;
}
export declare function dedupeStreetParts<T extends StreetAddressParts>(parts: T): T;
export interface PdpAddressInput extends StreetAddressParts {
    streetNumber?: string;
    city?: string;
    state?: string;
    zip?: string;
    /** One-line street fallback ("1500 SW 15th Street") when components missing. */
    street?: string;
}
export declare function normalizeUnitNumber(unitNumber?: string): string;
/** Canonical permanent URL — /homes/{address-slug} (no MLS number). */
export declare function generateStaticPropertyUrl(address: PdpAddressInput): string;
/** Legacy URL — /listing/{address-slug}-{mlsNumber}. */
export declare function generateLegacyPropertyUrl(address: PdpAddressInput, mlsNumber: string | number): string;
/** Direct URL by MLS number — /listing/{mlsNumber}. */
export declare function generateDirectPropertyUrl(mlsNumber: string | number): string;
/** Mirrors frontend generatePropertyUrl: components win, one-line street as fallback. */
export declare function generatePropertyUrl(address: PdpAddressInput): string;
export interface ListingLinks {
    canonical_path: string;
    canonical_url: string;
    legacy_path: string;
    legacy_url: string;
    direct_path: string;
    direct_url: string;
}
export declare function buildListingLinks(address: Record<string, unknown> | undefined, mlsNumber: string | undefined, siteUrl: string): ListingLinks;
/**
 * Compact, token-friendly summary of a Repliers listing, with PDP links.
 * Defensive: Repliers detail fields vary by board, so everything is optional.
 */
export declare function summarizeListing(listing: Record<string, any>, siteUrl: string): Record<string, unknown>;
//# sourceMappingURL=pdpLinks.d.ts.map