/**
 * MLS `details.style` / PropertySubType values that must never appear on the
 * public site (search, map, PDP, sitemap, aggregates).
 *
 * Repliers accepts `style=not:X` exclusions (same pattern as raw.StoriesTotal).
 * Keep in sync with frontend `EXCLUDED_PROPERTY_STYLES` in filter-types.ts.
 */
export const EXCLUDED_PROPERTY_STYLES = [
    'Timeshare',
    'Cabana',
    'Co-Ownership',
];
const EXCLUDED_LOWER = new Set(EXCLUDED_PROPERTY_STYLES.map((s) => s.toLowerCase()));
export function excludedStyleNotParams() {
    return EXCLUDED_PROPERTY_STYLES.map((s) => `not:${s}`);
}
export function isExcludedPropertyStyle(style) {
    const values = Array.isArray(style)
        ? style
        : style != null && style !== ''
            ? [style]
            : [];
    return values.some((v) => EXCLUDED_LOWER.has(String(v).toLowerCase()));
}
/**
 * Merge `not:Timeshare|Cabana|Co-Ownership` into Repliers `style` params and
 * strip any positive requests for those styles.
 */
export function applyExcludedPropertyStyles(params) {
    const existing = params['style'];
    const list = Array.isArray(existing)
        ? existing.map(String)
        : existing != null && existing !== ''
            ? [String(existing)]
            : [];
    const kept = list.filter((s) => {
        if (s.startsWith('not:'))
            return true;
        return !EXCLUDED_LOWER.has(s.toLowerCase());
    });
    for (const n of excludedStyleNotParams()) {
        if (!kept.includes(n))
            kept.push(n);
    }
    params['style'] = kept;
}
function asStyleBucket(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return null;
    return value;
}
function styleBucket(aggregates) {
    if (!aggregates || typeof aggregates !== 'object')
        return null;
    const tree = aggregates;
    return (asStyleBucket(tree.details?.style) ?? asStyleBucket(tree['details.style']));
}
function listingStyleExcluded(listing) {
    if (!listing || typeof listing !== 'object')
        return false;
    const details = listing.details;
    return isExcludedPropertyStyle(details?.style);
}
/**
 * Repliers still returns excluded styles in `details.style` aggregates (and
 * sometimes in listing rows) even when `style=not:` is sent. Drop them here
 * so Timeshare, Cabana, and Co-Ownership never reach the client.
 */
export function scrubExcludedPropertyStyles(body) {
    if (!body || typeof body !== 'object')
        return;
    const record = body;
    const bucket = styleBucket(record.aggregates);
    if (bucket) {
        for (const key of Object.keys(bucket)) {
            if (isExcludedPropertyStyle(key))
                delete bucket[key];
        }
    }
    if (Array.isArray(record.listings)) {
        record.listings = record.listings.filter((listing) => !listingStyleExcluded(listing));
    }
}
//# sourceMappingURL=excludedPropertyStyles.js.map