import { assertNoClubPlaceholders } from '../../lib/clubTemplatePlaceholder.js';
import { slugify } from './helpers.js';
/** MCP-only videoUrl/videoTitle map onto `videos` before Mongo writes. */
export function applyClubVideoShortcut(patch, src) {
    delete patch.videoUrl;
    delete patch.videoTitle;
    if (src.videoUrl === undefined)
        return;
    if (src.videoUrl === '') {
        patch.videos = [];
        return;
    }
    const title = src.videoTitle?.trim();
    patch.videos = title ? [{ url: src.videoUrl, title }] : [{ url: src.videoUrl }];
}
const MCP_ONLY_KEYS = new Set([
    'area',
    'subdivisions',
    'videoUrl',
    'videoTitle',
    'response',
    'id_or_slug',
    'updates',
]);
/**
 * Strip MCP-only keys, apply video shortcut + placeholder checks, return typed patch.
 */
export function buildClubUpdateInput(updates, opts = {}) {
    const { area: _area, subdivisions: _subs, videoUrl, videoTitle, response: _r, ...rest } = updates;
    const patch = { ...rest };
    for (const key of MCP_ONLY_KEYS)
        delete patch[key];
    applyClubVideoShortcut(patch, { videoUrl, videoTitle });
    if (patch.slug)
        patch.slug = slugify(String(patch.slug));
    if (opts.areaId)
        patch.areaId = opts.areaId;
    assertNoClubPlaceholders(patch, opts.tool ?? 'update_club');
    return patch;
}
export function buildClubCreateInput(input, areaId, tool = 'create_club') {
    const { area: _area, subdivisions: _subs, videoUrl, videoTitle, response: _r, name, slug: slugIn, ...rest } = input;
    if (typeof name !== 'string' || name.trim().length < 2) {
        throw new Error('name is required');
    }
    const createDoc = {
        ...rest,
        name,
        slug: slugIn ? slugify(String(slugIn)) : slugify(name),
        areaId,
        status: rest.status ?? 'draft',
    };
    applyClubVideoShortcut(createDoc, { videoUrl, videoTitle });
    assertNoClubPlaceholders(createDoc, tool);
    return createDoc;
}
//# sourceMappingURL=mcpClubWrites.js.map