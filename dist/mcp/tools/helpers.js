import mongoose from 'mongoose';
import { ClubModel } from '../../models/Club.js';
import { MlsSubdivisionGroupModel } from '../../models/MlsSubdivisionGroup.js';
export function jsonResult(data) {
    return {
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }],
    };
}
/** Throws inside a tool handler → surfaced to the MCP client as a tool error. */
export function assertWrite(auth) {
    if (!auth.scopes.includes('write')) {
        throw new Error(`API key "${auth.keyName ?? 'unknown'}' is read-only. ` +
            `Create a key with the "write" scope to modify settings or content.`);
    }
}
export function slugify(input) {
    return input
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9\s-]/g, '')
        .replace(/\s+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-+|-+$/g, '');
}
/** Caps list responses so a tool call can't return an unbounded payload. */
export function clampLimit(value, fallback = 50, max = 200) {
    const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback;
    return Math.min(Math.max(1, Math.floor(n)), max);
}
/** Escapes a string for safe use inside a RegExp. */
export function escapeRegExp(input) {
    return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
/**
 * Resolves a club reference (Mongo id or slug) to its ObjectId.
 * Returns null when no club matches either form.
 */
export async function resolveClubObjectId(ref) {
    if (mongoose.Types.ObjectId.isValid(ref)) {
        const byId = await ClubModel.findById(ref).select({ _id: 1 }).lean();
        if (byId)
            return byId._id;
    }
    const bySlug = await ClubModel.findOne({ slug: ref.toLowerCase() })
        .select({ _id: 1 })
        .lean();
    return bySlug?._id ?? null;
}
/**
 * Resolves subdivision group references (exact label, case-insensitive, or
 * Mongo id) to group docs. Unknown refs land in `missing` so tools can report
 * them instead of failing the whole batch.
 */
export async function resolveSubdivisionGroups(refs) {
    const found = [];
    const missing = [];
    for (const ref of refs) {
        let doc = null;
        if (mongoose.Types.ObjectId.isValid(ref)) {
            doc = await MlsSubdivisionGroupModel.findById(ref).lean();
        }
        if (!doc) {
            doc = await MlsSubdivisionGroupModel.findOne({
                label: new RegExp(`^${escapeRegExp(ref)}$`, 'i'),
            }).lean();
        }
        if (doc) {
            found.push({
                ref,
                id: String(doc._id),
                label: doc.label,
                clubId: doc.clubId ? String(doc.clubId) : null,
            });
        }
        else {
            missing.push(ref);
        }
    }
    return { found, missing };
}
/** Large polygon fields omitted from default MCP club payloads. */
export const CLUB_HEAVY_FIELDS = ['boundary', 'excludeBoundary'];
export function resolveClubMcpResponseMode(mode) {
    return mode ?? 'summary';
}
/** Mongoose select string when fetching clubs for MCP (summary = skip polygons). */
export function clubMcpSelect(mode) {
    return resolveClubMcpResponseMode(mode) === 'summary' ? '-boundary -excludeBoundary' : undefined;
}
export function trimClubForMcp(doc, mode) {
    if (resolveClubMcpResponseMode(mode) === 'full')
        return doc;
    const out = { ...doc };
    for (const key of CLUB_HEAVY_FIELDS)
        delete out[key];
    return out;
}
//# sourceMappingURL=helpers.js.map