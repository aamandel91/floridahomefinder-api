/**
 * raw.MainLevelBedrooms=gte:1, raw.StoriesTotal=gte:N, raw.EntryLevel=gte:N,
 * raw.BathroomsFull=gte:N, and raw.FinancingTerms all return 0 listings.
 * Numeric minimums exclude 0..N-1 and null. Financing is raw.ListingTerms
 * (VA is the token VaLoan).
 * minBathroomsFull is ignored (unfiltered count). minBaths counts total
 * bathrooms, so a 2 full + 1 half home matches minBaths=3.
 * Boards 175+177:
 *   StoriesTotal gte:3 → 0 · not:0+not:1+not:2+not:null → 23,633 (Oct 9 2026)
 *   EntryLevel   gte:3 → 0 · same exclusions → 24,309
 *   BathroomsFull gte:3 → 0 · not:0+not:1+not:2+not:null filters full baths (Oct 15 2026)
 */
const atLeastExclusions = (min, cap) => {
    const n = Math.round(min);
    if (!Number.isFinite(n) || n < 1)
        return null;
    const nots = ['not:0'];
    for (let i = 1; i < Math.min(n, cap); i++)
        nots.push(`not:${i}`);
    nots.push('not:null');
    return nots;
};
const MAIN_FLOOR_BEDROOM_RAW = ['not:0', 'not:null'];
const FINANCING_MLS_TOKEN = {
    fha: 'FHA',
    va: 'VaLoan',
    'va loan': 'VaLoan',
    valoan: 'VaLoan',
    cash: 'Cash',
    'cash only': 'Cash',
    assumable: 'Assumable',
};
/** True when the request asks for accepted financing. The pin index does not store ListingTerms. */
export const hasFinancingFilter = (params) => asList(params['raw.ListingTerms']).length > 0 ||
    asList(params['raw.FinancingTerms']).length > 0;
const asList = (value) => {
    if (Array.isArray(value))
        return value.map(String);
    if (value == null || value === '')
        return [];
    return [String(value)];
};
const financingToken = (value) => {
    const token = value.startsWith('contains:')
        ? value.slice('contains:'.length)
        : value;
    return FINANCING_MLS_TOKEN[token.trim().toLowerCase()] ?? token;
};
export const rewriteZeroResultRawFilters = (params) => {
    // Copy into a concrete record. Writing through generic T is illegal: a caller
    // could narrow one of these keys to a type that rejects the rewritten value.
    const next = { ...params };
    const bedrooms = asList(next['raw.MainLevelBedrooms']);
    if (bedrooms.some((value) => value === 'gte:1')) {
        next['raw.MainLevelBedrooms'] = [...MAIN_FLOOR_BEDROOM_RAW];
    }
    // minBaths is total bathrooms (full + half). The bath stepper means full
    // baths only. gte: on raw.BathroomsFull returns 0, so exclude lower counts.
    const minBaths = Number(next['minBaths']);
    if (Number.isFinite(minBaths) && minBaths > 0) {
        const full = Math.floor(minBaths);
        delete next['minBaths'];
        if (full >= 1) {
            const exclusions = atLeastExclusions(full, 30);
            if (exclusions)
                next['raw.BathroomsFull'] = exclusions;
        }
    }
    for (const [key, cap] of [
        ['raw.StoriesTotal', 20],
        ['raw.EntryLevel', 80],
    ]) {
        const values = asList(next[key]);
        if (values.length === 1 && values[0].startsWith('gte:')) {
            const exclusions = atLeastExclusions(Number(values[0].slice(4)), cap);
            if (exclusions)
                next[key] = exclusions;
        }
    }
    // SR-08: waterfront=Y overlaps raw.WaterfrontYN=false (Parkland audit:
    // Y 51 + false 138 of 168, 21 in both). The RESO flag partitions the
    // inventory (true 30 + false 138 = 168), so rewrite Y/N onto it.
    const waterfront = next['waterfront'];
    if (waterfront === 'Y' || waterfront === 'N') {
        if (next['raw.WaterfrontYN'] == null || next['raw.WaterfrontYN'] === '') {
            next['raw.WaterfrontYN'] = waterfront === 'Y' ? 'true' : 'false';
        }
        delete next['waterfront'];
    }
    // SR-02: contains:NoLease substring-matches NoLease1stYearOwned (~3.4k),
    // and Repliers ignores notContains: when mixed with contains: on the same
    // field. Rewrite to the exact token NoLease (~273).
    const restrictionsField = 'raw.CustomProperty_Restrictions';
    const restrictions = asList(next[restrictionsField]);
    const wantsExactNoLease = restrictions.some((value) => {
        const lower = value.toLowerCase();
        return lower === 'nolease' || lower === 'contains:nolease';
    });
    if (wantsExactNoLease) {
        const kept = restrictions.filter((value) => {
            const lower = value.toLowerCase();
            return (lower !== 'nolease' &&
                lower !== 'contains:nolease' &&
                lower !== 'notcontains:nolease1styearowned');
        });
        next[restrictionsField] =
            kept.length === 0 ? 'NoLease' : [...kept, 'NoLease'];
        const operators = asList(next['operator']).filter((op) => op !== `and:${restrictionsField}`);
        if (operators.length === 0)
            delete next['operator'];
        else
            next['operator'] = operators.length === 1 ? operators[0] : operators;
    }
    const financing = asList(next['raw.FinancingTerms']);
    if (financing.length) {
        const mapped = financing.map((value) => {
            const token = financingToken(value);
            // "Cash" alone is the cash-only ListingTerms value. contains:Cash matches
            // almost every listing because Conventional is paired with Cash.
            if (token === 'Cash')
                return 'Cash';
            return `contains:${token}`;
        });
        const existing = asList(next['raw.ListingTerms']);
        next['raw.ListingTerms'] = [...new Set([...existing, ...mapped])];
        delete next['raw.FinancingTerms'];
    }
    return next;
};
//# sourceMappingURL=zeroResultRawFilters.js.map