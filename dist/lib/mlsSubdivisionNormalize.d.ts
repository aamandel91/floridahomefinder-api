/**
 * MLS `address.neighborhood` is a free-text agent field (legal subdivision /
 * community). Boards dump near-duplicates: "1 South Side Park" vs
 * "South Side Park" vs "1 Southside Park", double spaces, punctuation noise.
 *
 * We never invent names — we only group exact MLS strings that soft-match so
 * the picker shows one clean label, then expand back to every raw variant
 * when searching (Repliers needs exact neighborhood match).
 */
/**
 * Palm Beach / county appraisal “zone” dumps — not buyer communities.
 * e.g. "Palm Beach 4750; 4760; 4770; 4780; 4860; 4870; 488"
 *      "Palm Bch 4180;4190;4240;4250;4260;4270;4280;4290"
 */
export declare function isMlsZoneCodeSubdivision(name: string): boolean;
/** Official-records / condo-declaration dumps — keep in raw for search, never as chip. */
export declare function looksLikeLegalRecordSubdivision(name: string): boolean;
export declare function isJunkSubdivisionName(name: string): boolean;
/**
 * Soft key with trailing Sec/Ph/Unit + number (and bare trailing plat numbers)
 * stripped — used only to fold section/phase variants under one parent.
 * Leading 3+ digit building IDs are preserved.
 */
export declare function subdivisionParentSoftKey(name: string): string;
/**
 * Buyer-facing chip label. When Sec/Ph/Unit variants are folded under one
 * parent, name the whole community — never one section's spelling
 * ("Pheasant Walk", not "Pheasant Walk Sec 2").
 */
export declare function preferCommunityLabel(variants: readonly string[]): string;
/**
 * Soft key for grouping near-duplicates.
 * Strips only 1–2 digit plat prefixes ("1 South Side Park" → south side park),
 * NOT 3+ digit building numbers ("1060 Brickell Condo" stays distinct).
 * Treats "&" and "AND" as the same token so MLS spellings collapse together.
 */
export declare function subdivisionSoftKey(name: string): string;
/** Same subdivision under &/AND, case, or MLS truncation differences. */
export declare function isSubdivisionSpellingOf(seed: string, candidate: string): boolean;
/** MLS field cut off mid-word ("Country C") — never show this as the chip. */
export declare function looksTruncatedSubdivision(name: string): boolean;
/** Prefer the longest complete MLS spelling for buyer-facing labels. */
export declare function preferFullSubdivisionName(variants: readonly string[]): string;
/** Exact & ↔ AND spellings Repliers may store as separate neighborhood strings. */
export declare function andAmpVariants(name: string): string[];
/**
 * Every MLS spelling of `seed` found in `catalog`, plus &/AND variants.
 * Used when there is no LiveBy polygon and Repliers needs exact neighborhood match.
 */
export declare function matchSubdivisionSpellings(seed: string, catalog: readonly string[]): string[];
/**
 * Resolve a buyer-facing label + every search spelling for an MLS subdivision.
 * Returns null when the only forms still look truncated — callers should use ZIP.
 */
export declare function resolveSubdivisionForCompare(seed: string, catalog: readonly string[]): {
    displayName: string;
    neighborhoods: string[];
} | null;
export declare function preferredDisplayName(variants: readonly string[]): string;
export type SubdivisionGroup = {
    /** Clean label shown in the picker. */
    label: string;
    /** Exact MLS strings that must all be sent on search. */
    raw: string[];
};
/** Offline curated map (see `data/mls-communities-curated.json`). */
export type CuratedSubdivisionMap = {
    version: number;
    curatedAt?: string;
    source?: string;
    /** Exact MLS strings hidden from the picker (zone codes, junk). */
    hidden?: string[];
    groups: Array<{
        label: string;
        raw: string[];
        /** rule = deterministic script; llm = model draft; reviewed = human OK */
        confidence?: 'rule' | 'llm' | 'reviewed';
    }>;
};
/**
 * Group live aggregate names into picker chips.
 *
 * 1. Drop junk / zone codes
 * 2. Soft-key buckets (plat prefix, &/AND)
 * 3. Fold Sec/Ph/Unit + truncation siblings into one group
 * 4. Label = longest complete MLS spelling (never invent names)
 */
export declare function groupSubdivisionNames(names: readonly string[]): SubdivisionGroup[];
/**
 * Overlay an offline curated map onto live aggregate names.
 * Curated `raw` variants not in the live list are still kept for search expand.
 * New live spellings that soft-match a curated group (parent Sec/Ph/Condo key or
 * truncation) fold into that group; only true unknowns fall through to rules.
 */
export declare function applyCuratedSubdivisionMap(liveNames: readonly string[], curated: CuratedSubdivisionMap | null | undefined): SubdivisionGroup[];
/** Expand clean labels (or prior raw values) to every exact MLS string. */
export declare function expandSubdivisionSelection(selected: readonly string[], groups: readonly SubdivisionGroup[]): string[];
/** Collapse stored raw MLS values into one chip label per group. */
export declare function collapseSubdivisionValues(selected: readonly string[], groups: readonly SubdivisionGroup[]): string[];
//# sourceMappingURL=mlsSubdivisionNormalize.d.ts.map