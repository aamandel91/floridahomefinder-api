/** Bracket tokens like [Year], [N], $[X] — unfinished admin templates. */
const BRACKET_PLACEHOLDER = /\[[^\]\n]{1,80}\]/;
/** Exact copy that is only a field label / example, not real content. */
const LITERAL_PLACEHOLDER = new Set([
    'guide title - example',
    'guide content (markdown)',
    'guide content (markdown).',
    'guide content',
    'annual dues range',
    'dues range',
]);
export function stringHasClubPlaceholder(value) {
    const text = value.trim();
    if (!text)
        return false;
    if (BRACKET_PLACEHOLDER.test(text))
        return true;
    return LITERAL_PLACEHOLDER.has(text.toLowerCase());
}
export function findClubPlaceholderPaths(value, path = '') {
    if (typeof value === 'string') {
        return stringHasClubPlaceholder(value) ? [path || '(value)'] : [];
    }
    if (Array.isArray(value)) {
        return value.flatMap((item, i) => findClubPlaceholderPaths(item, path ? `${path}[${i}]` : `[${i}]`));
    }
    if (value && typeof value === 'object') {
        return Object.entries(value).flatMap(([key, child]) => findClubPlaceholderPaths(child, path ? `${path}.${key}` : key));
    }
    return [];
}
export function hasTemplatePlaceholder(value) {
    return typeof value === 'string' && BRACKET_PLACEHOLDER.test(value);
}
const SCRUB_CONTENT_KEYS = [
    'description',
    'aiSummary',
    'metaTitle',
    'metaDescription',
    'duesRange',
    'bestFor',
    'guideTitle',
    'guideContent',
    'sourcesNote',
    'gateAddress',
    'keyFacts',
    'highlights',
    'amenities',
    'amenityDetails',
    'feeRows',
    'faqs',
    'prosCons',
    'nearbyPlaces',
    'videos',
    'subPages',
    'documents',
];
function scrubPreviewValue(value) {
    if (typeof value === 'string') {
        return stringHasClubPlaceholder(value) || hasTemplatePlaceholder(value) ? undefined : value;
    }
    if (Array.isArray(value)) {
        return value
            .map(scrubPreviewValue)
            .filter((item) => {
            if (item == null || item === '')
                return false;
            if (typeof item === 'object' && !Array.isArray(item) && Object.keys(item).length === 0) {
                return false;
            }
            return true;
        });
    }
    if (value && typeof value === 'object') {
        const out = {};
        for (const [key, child] of Object.entries(value)) {
            const next = scrubPreviewValue(child);
            if (next !== undefined)
                out[key] = next;
        }
        return out;
    }
    return value;
}
/** Same scrub the public club page applies before render. */
export function scrubClubPlaceholders(club) {
    const next = { ...club };
    for (const key of SCRUB_CONTENT_KEYS) {
        if (!(key in next))
            continue;
        const scrubbed = scrubPreviewValue(next[key]);
        if (scrubbed === undefined)
            delete next[key];
        else
            next[key] = scrubbed;
    }
    return next;
}
export function assertNoClubPlaceholders(patch, tool = 'update_club') {
    const paths = findClubPlaceholderPaths(patch);
    if (!paths.length)
        return;
    throw new Error(`${tool} rejected template placeholders in: ${paths.join(', ')}. ` +
        'Remove bracket tokens like [Year], [N], or $[X], and replace admin defaults such as ' +
        '"Annual Dues Range" or "Guide Title - Example".');
}
//# sourceMappingURL=clubTemplatePlaceholder.js.map