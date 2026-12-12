/**
 * Backfill `clubId` on curated subdivision documents.
 *
 * The City → Club → Subdivision restructure moved subdivisions under clubs.
 * Documents created before that change have no parent. This script assigns
 * one by matching the subdivision's raw MLS spellings (and its label) against
 * each club's `repliersFilters.neighborhood` / `name` within the same city.
 *
 * Matching is deliberately conservative — a subdivision that cannot be matched
 * confidently is left WITHOUT a club (and therefore without a public nested
 * URL) rather than being attached to the wrong one.
 *
 * Usage:
 *   node --import tsx/esm src/scripts/migrateSubdivisionClubIds.ts            # dry run
 *   node --import tsx/esm src/scripts/migrateSubdivisionClubIds.ts --apply    # write
 *   node --import tsx/esm src/scripts/migrateSubdivisionClubIds.ts --apply --overwrite
 */
export {};
//# sourceMappingURL=migrateSubdivisionClubIds.d.ts.map