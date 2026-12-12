/**
 * Canonical Florida county names (67). Used to filter Repliers area aggregates
 * and to normalize St./Saint spelling variants.
 */
export const FLORIDA_COUNTIES = [
    'Alachua',
    'Baker',
    'Bay',
    'Bradford',
    'Brevard',
    'Broward',
    'Calhoun',
    'Charlotte',
    'Citrus',
    'Clay',
    'Collier',
    'Columbia',
    'DeSoto',
    'Dixie',
    'Duval',
    'Escambia',
    'Flagler',
    'Franklin',
    'Gadsden',
    'Gilchrist',
    'Glades',
    'Gulf',
    'Hamilton',
    'Hardee',
    'Hendry',
    'Hernando',
    'Highlands',
    'Hillsborough',
    'Holmes',
    'Indian River',
    'Jackson',
    'Jefferson',
    'Lafayette',
    'Lake',
    'Lee',
    'Leon',
    'Levy',
    'Liberty',
    'Madison',
    'Manatee',
    'Marion',
    'Martin',
    'Miami-Dade',
    'Monroe',
    'Nassau',
    'Okaloosa',
    'Okeechobee',
    'Orange',
    'Osceola',
    'Palm Beach',
    'Pasco',
    'Pinellas',
    'Polk',
    'Putnam',
    'Santa Rosa',
    'Sarasota',
    'Seminole',
    'St. Johns',
    'St. Lucie',
    'Sumter',
    'Suwannee',
    'Taylor',
    'Union',
    'Volusia',
    'Wakulla',
    'Walton',
    'Washington',
];
/** Lowercase, strip "county", punctuation, normalize St/Saint. */
export function normalizeCounty(name) {
    return name
        .toLowerCase()
        .replace(/\bcounty\b/g, '')
        .replace(/\bsaint\b/g, 'st')
        .replace(/[^a-z0-9]+/g, '')
        .trim();
}
const CANONICAL_BY_KEY = new Map(FLORIDA_COUNTIES.map((c) => [normalizeCounty(c), c]));
/** Map a raw name to the canonical FL county, or null if not Florida. */
export function toCanonicalFloridaCounty(name) {
    return CANONICAL_BY_KEY.get(normalizeCounty(name)) ?? null;
}
//# sourceMappingURL=floridaCounties.js.map