/**
 * Curated MLS subdivision / community map.
 * Same shape the frontend picker expects (applyCuratedSubdivisionMap).
 */
export const MLS_SUBDIVISION_CURATION_KEY = 'mls_subdivision_curation';
export const EMPTY_MLS_SUBDIVISION_CURATION = {
    version: 1,
    curatedAt: new Date(0).toISOString(),
    source: 'empty',
    note: 'Not curated yet — run POST /admin/mls-subdivision-curation/rebuild',
    hidden: [],
    groups: [],
};
//# sourceMappingURL=mlsSubdivisionCuration.js.map