import mongoose from 'mongoose'
import type { ApiKeyScope } from '../../models/ApiKey.js'
import { ClubModel } from '../../models/Club.js'
import { MlsSubdivisionGroupModel } from '../../models/MlsSubdivisionGroup.js'

/** Shared per-connection auth context passed to every tool module. */
export interface McpAuth {
  scopes: ApiKeyScope[]
  keyName?: string
  /** Mongo id of the API key (exact self-checks, change ownership). */
  keyId?: string
}

export function hasScope(auth: McpAuth, scope: ApiKeyScope): boolean {
  return auth.scopes.includes(scope)
}

/** Lead names, emails, phones and activity need the "leads" scope. */
export function assertLeads(auth: McpAuth): void {
  if (!hasScope(auth, 'leads')) {
    throw new Error(
      `API key "${auth.keyName ?? 'unknown'}" can't see leads. ` +
        `Create a key with the "leads" scope in Admin > MCP to read lead names, contacts and activity.`,
    )
  }
}

export function jsonResult(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  }
}

/** Throws inside a tool handler → surfaced to the MCP client as a tool error. */
export function assertWrite(auth: McpAuth): void {
  if (!auth.scopes.includes('write')) {
    throw new Error(
      `API key "${auth.keyName ?? 'unknown'}" is read-only. ` +
        `Create a key with the "write" scope to modify settings or content.`,
    )
  }
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
}

/** Caps list responses so a tool call can't return an unbounded payload. */
export function clampLimit(value: number | undefined, fallback = 50, max = 200): number {
  const n = typeof value === 'number' && Number.isFinite(value) ? value : fallback
  return Math.min(Math.max(1, Math.floor(n)), max)
}

/** Escapes a string for safe use inside a RegExp. */
export function escapeRegExp(input: string): string {
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Resolves a club reference (Mongo id or slug) to its ObjectId.
 * Returns null when no club matches either form.
 */
export async function resolveClubObjectId(
  ref: string,
): Promise<mongoose.Types.ObjectId | null> {
  if (mongoose.Types.ObjectId.isValid(ref)) {
    const byId = await ClubModel.findById(ref).select({ _id: 1 }).lean()
    if (byId) return byId._id as mongoose.Types.ObjectId
  }
  const bySlug = await ClubModel.findOne({ slug: ref.toLowerCase() })
    .select({ _id: 1 })
    .lean()
  return (bySlug?._id as mongoose.Types.ObjectId | undefined) ?? null
}

export interface ResolvedSubdivisionGroup {
  /** The ref the caller passed (label or id). */
  ref: string
  id: string
  label: string
  clubId: string | null
}

/**
 * Resolves subdivision group references (exact label, case-insensitive, or
 * Mongo id) to group docs. Unknown refs land in `missing` so tools can report
 * them instead of failing the whole batch.
 */
export async function resolveSubdivisionGroups(
  refs: string[],
): Promise<{ found: ResolvedSubdivisionGroup[]; missing: string[] }> {
  const found: ResolvedSubdivisionGroup[] = []
  const missing: string[] = []
  for (const ref of refs) {
    let doc = null
    if (mongoose.Types.ObjectId.isValid(ref)) {
      doc = await MlsSubdivisionGroupModel.findById(ref).lean()
    }
    if (!doc) {
      doc = await MlsSubdivisionGroupModel.findOne({
        label: new RegExp(`^${escapeRegExp(ref)}$`, 'i'),
      }).lean()
    }
    if (doc) {
      found.push({
        ref,
        id: String(doc._id),
        label: doc.label,
        clubId: doc.clubId ? String(doc.clubId) : null,
      })
    } else {
      missing.push(ref)
    }
  }
  return { found, missing }
}

/** Large polygon fields omitted from default MCP club payloads. */
export const CLUB_HEAVY_FIELDS = ['boundary', 'excludeBoundary'] as const

export type ClubMcpResponseMode = 'summary' | 'full'

export function resolveClubMcpResponseMode(mode?: ClubMcpResponseMode): ClubMcpResponseMode {
  return mode ?? 'summary'
}

/** Mongoose select string when fetching clubs for MCP (summary = skip polygons). */
export function clubMcpSelect(mode?: ClubMcpResponseMode): string | undefined {
  return resolveClubMcpResponseMode(mode) === 'summary' ? '-boundary -excludeBoundary' : undefined
}

export function trimClubForMcp<T extends Record<string, unknown>>(
  doc: T,
  mode?: ClubMcpResponseMode,
): T {
  if (resolveClubMcpResponseMode(mode) === 'full') return doc
  const out = { ...doc }
  for (const key of CLUB_HEAVY_FIELDS) delete out[key]
  return out
}
