import mongoose from 'mongoose';
import type { ApiKeyScope } from '../../models/ApiKey.js';
/** Shared per-connection auth context passed to every tool module. */
export interface McpAuth {
    scopes: ApiKeyScope[];
    keyName?: string;
}
export declare function jsonResult(data: unknown): {
    content: {
        type: "text";
        text: string;
    }[];
};
/** Throws inside a tool handler → surfaced to the MCP client as a tool error. */
export declare function assertWrite(auth: McpAuth): void;
export declare function slugify(input: string): string;
/** Caps list responses so a tool call can't return an unbounded payload. */
export declare function clampLimit(value: number | undefined, fallback?: number, max?: number): number;
/** Escapes a string for safe use inside a RegExp. */
export declare function escapeRegExp(input: string): string;
/**
 * Resolves a club reference (Mongo id or slug) to its ObjectId.
 * Returns null when no club matches either form.
 */
export declare function resolveClubObjectId(ref: string): Promise<mongoose.Types.ObjectId | null>;
export interface ResolvedSubdivisionGroup {
    /** The ref the caller passed (label or id). */
    ref: string;
    id: string;
    label: string;
    clubId: string | null;
}
/**
 * Resolves subdivision group references (exact label, case-insensitive, or
 * Mongo id) to group docs. Unknown refs land in `missing` so tools can report
 * them instead of failing the whole batch.
 */
export declare function resolveSubdivisionGroups(refs: string[]): Promise<{
    found: ResolvedSubdivisionGroup[];
    missing: string[];
}>;
/** Large polygon fields omitted from default MCP club payloads. */
export declare const CLUB_HEAVY_FIELDS: readonly ["boundary", "excludeBoundary"];
export type ClubMcpResponseMode = 'summary' | 'full';
export declare function resolveClubMcpResponseMode(mode?: ClubMcpResponseMode): ClubMcpResponseMode;
/** Mongoose select string when fetching clubs for MCP (summary = skip polygons). */
export declare function clubMcpSelect(mode?: ClubMcpResponseMode): string | undefined;
export declare function trimClubForMcp<T extends Record<string, unknown>>(doc: T, mode?: ClubMcpResponseMode): T;
//# sourceMappingURL=helpers.d.ts.map