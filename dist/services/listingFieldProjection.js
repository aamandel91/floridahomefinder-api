function pickPath(source, target, path) {
    const [head, ...rest] = path;
    if (!head || !(head in source))
        return;
    if (!rest.length) {
        target[head] = source[head];
        return;
    }
    const child = source[head];
    if (!child || typeof child !== 'object' || Array.isArray(child))
        return;
    const existing = (target[head] && typeof target[head] === 'object' ? target[head] : {});
    target[head] = existing;
    pickPath(child, existing, rest);
}
export function projectListingToFields(listing, fieldsParam) {
    if (!fieldsParam?.trim() || !listing || typeof listing !== 'object')
        return listing;
    const out = {};
    const rawWanted = [];
    for (const rawField of fieldsParam.split(',').map((f) => f.trim()).filter(Boolean)) {
        const capped = rawField.match(/^([A-Za-z0-9_]+)\[(\d+)\]$/);
        if (capped) {
            const value = listing[capped[1]];
            if (Array.isArray(value))
                out[capped[1]] = value.slice(0, Number(capped[2]));
            continue;
        }
        if (rawField.startsWith('raw.')) {
            rawWanted.push(rawField.slice(4));
            continue;
        }
        if (rawField === 'raw')
            continue; // never ship raw (scrubber folds to mlsExtras)
        pickPath(listing, out, rawField.split('.'));
    }
    // Scrubbed listings carry allowlisted raw.* as mlsExtras.
    if (rawWanted.length) {
        const extras = listing['mlsExtras'];
        if (extras) {
            const picked = {};
            for (const key of rawWanted)
                if (key in extras)
                    picked[key] = extras[key];
            if (Object.keys(picked).length)
                out['mlsExtras'] = picked;
        }
    }
    return out;
}
export function projectSearchResultToFields(result, fieldsParam) {
    if (!fieldsParam?.trim() || !Array.isArray(result?.listings))
        return result;
    return { ...result, listings: result.listings.map((l) => projectListingToFields(l, fieldsParam)) };
}
//# sourceMappingURL=listingFieldProjection.js.map