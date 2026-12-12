import type { CreateClubInput, UpdateClubInput } from '../../types/club.js';
/** MCP-only videoUrl/videoTitle map onto `videos` before Mongo writes. */
export declare function applyClubVideoShortcut(patch: Record<string, unknown>, src: {
    videoUrl?: string;
    videoTitle?: string;
}): void;
/**
 * Strip MCP-only keys, apply video shortcut + placeholder checks, return typed patch.
 */
export declare function buildClubUpdateInput(updates: Record<string, unknown>, opts?: {
    areaId?: string;
    tool?: string;
}): UpdateClubInput;
export declare function buildClubCreateInput(input: Record<string, unknown>, areaId: string, tool?: string): CreateClubInput;
//# sourceMappingURL=mcpClubWrites.d.ts.map