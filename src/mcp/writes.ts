import crypto from 'node:crypto'
import mongoose from 'mongoose'
import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult, ToolAnnotations } from '@modelcontextprotocol/sdk/types.js'
import { jsonResult, clampLimit, hasScope, type McpAuth } from './tools/helpers.js'
import { NeighborhoodPageModel } from '../models/NeighborhoodPage.js'
import { neighborhoodPagePaths, rebuildWebPages } from '../lib/webPageRebuild.js'

/**
 * Every MCP write goes through two steps (Ruuster's crm_change_preview /
 * crm_change_apply pattern, for every write tool on this server):
 *
 *   1. Calling a write tool saves a PREVIEW in mcp_changes and changes nothing.
 *      The answer shows what would change and the docs as they are now.
 *   2. apply_change(change_id, confirm: true) runs it, once, for the same key,
 *      within an hour. The docs before and after are kept for undo.
 *
 * Every preview, apply and undo is logged for 180 days (who, what, when,
 * the person's own words, result). undo_change previews the reverse of an
 * applied change; it refuses when the docs changed again since.
 *
 * Tool modules don't change: createMcpServer wraps server.registerTool, and
 * WRITE_SPECS (writeSpecs.ts) names every write tool. A guard test checks that
 * every tool calling assertWrite is listed there.
 */

export type SnapshotTarget = { collection: string; filter: Record<string, unknown> }

export interface WriteSpec {
  /** Deletes or replaces data (shown to clients as destructiveHint). */
  destructive?: boolean
  /** Reaches a system outside this database (SureSend, email). */
  external?: boolean
  /** Needs the "leads" scope (lead contacts or activity), checked at preview too. */
  needsLeads?: boolean
  /** Docs the write will touch, read before applying (enables undo). */
  targets?: (args: Record<string, unknown>) => Promise<SnapshotTarget[]>
  /** Docs a create made, read from its result (enables undo of a create). */
  created?: (result: unknown) => SnapshotTarget[]
  /** Why undo isn't offered, when it isn't. */
  noUndo?: string
  /** One-line description shown in the preview. */
  summary?: (args: Record<string, unknown>) => string
}

type Handler = (args: Record<string, unknown>, extra: unknown) => Promise<CallToolResult> | CallToolResult

type Snapshot = SnapshotTarget & { doc: Record<string, unknown> | null }

export type McpChange = {
  id: string
  kind: 'write' | 'undo'
  tool: string
  /** Arguments as JSON text (exact round trip, no BSON key limits). */
  argsJson: string
  summary: string
  request?: string
  status: 'preview' | 'applying' | 'applied' | 'failed' | 'cancelled'
  keyId: string
  keyName: string
  site: string
  createdAt: Date
  expiresAt: Date
  appliedAt?: Date
  undoOf?: string
  undoneBy?: string
  before?: Snapshot[]
  after?: Snapshot[]
  error?: string
  resultPreview?: string
}

const COLLECTION = 'mcp_changes'
export const PREVIEW_TTL_MS = 60 * 60 * 1000
const LOG_DAYS = 180

function col(): mongoose.mongo.Collection<McpChange> {
  const db = mongoose.connection.db
  if (!db) throw new Error('Database not connected')
  return db.collection<McpChange>(COLLECTION)
}

let indexReady = false
async function ensureIndexes(): Promise<void> {
  if (indexReady) return
  await col().createIndex({ id: 1 }, { unique: true })
  await col().createIndex({ createdAt: 1 }, { expireAfterSeconds: LOG_DAYS * 24 * 60 * 60 })
  await col().createIndex({ tool: 1, createdAt: -1 })
  indexReady = true
}

// ── Pure helpers (unit tested) ──────────────────────────────────────────────

const SECRET_KEY_RE = /secret|keyhash|password|token|plaintext|apikey/i

/** Copies a value with secret-looking fields replaced, for previews and logs. */
export function redact(value: unknown, depth = 0): unknown {
  if (depth > 12 || value == null) return value
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1))
  if (value instanceof Date) return value
  if (typeof value === 'object') {
    if (value instanceof mongoose.Types.ObjectId) return String(value)
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SECRET_KEY_RE.test(k) ? (v == null ? v : '[hidden]') : redact(v, depth + 1)
    }
    return out
  }
  return value
}

/** Keeps a preview readable: long strings and big arrays are shortened. */
export function shorten(value: unknown, depth = 0): unknown {
  if (value == null) return value
  if (typeof value === 'string') return value.length > 600 ? `${value.slice(0, 600)}… (${value.length} chars)` : value
  if (Array.isArray(value)) {
    const head = value.slice(0, 25).map((v) => shorten(v, depth + 1))
    return value.length > 25 ? [...head, `… ${value.length - 25} more`] : head
  }
  if (typeof value === 'object' && !(value instanceof Date)) {
    if (depth > 6) return '[…]'
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = shorten(v, depth + 1)
    return out
  }
  return value
}

/** Same document (or both missing)? Compared as canonical extended JSON. */
export function sameDoc(a: unknown, b: unknown): boolean {
  if (a == null || b == null) return a == null && b == null
  const ejson = mongoose.mongo.BSON.EJSON
  return ejson.stringify(a as object, { relaxed: false }) === ejson.stringify(b as object, { relaxed: false })
}

export function defaultSummary(tool: string, args: Record<string, unknown>): string {
  const ref = ['id_or_slug', 'id', 'key', 'pageType', 'name', 'title', 'label', 'email']
    .map((k) => args[k])
    .find((v) => typeof v === 'string' && v)
  return ref ? `${tool} (${String(ref).slice(0, 80)})` : tool
}

/** Result text → parsed JSON when it is JSON (tool results are JSON text). */
export function resultJson(result: CallToolResult): unknown {
  const first = result.content?.[0]
  if (!first || first.type !== 'text') return undefined
  try {
    return JSON.parse(first.text)
  } catch {
    return undefined
  }
}

/** Pulls `_id` / `id` from a create result ({ area: {...} } or the doc itself). */
export function createdIdFrom(result: unknown, keys: string[] = []): string | null {
  if (!result || typeof result !== 'object') return null
  const r = result as Record<string, unknown>
  for (const k of keys) {
    const inner = r[k]
    const id = createdIdFrom(inner)
    if (id) return id
  }
  const raw = r['_id'] ?? r['id']
  if (typeof raw === 'string' && mongoose.Types.ObjectId.isValid(raw)) return raw
  if (raw && typeof raw === 'object' && '$oid' in (raw as object)) return String((raw as { $oid: string }).$oid)
  return null
}

export function oid(id: string): mongoose.Types.ObjectId {
  return new mongoose.Types.ObjectId(id)
}

// ── Snapshots ───────────────────────────────────────────────────────────────

async function readSnapshots(targets: SnapshotTarget[]): Promise<Snapshot[]> {
  const db = mongoose.connection.db
  if (!db) throw new Error('Database not connected')
  const out: Snapshot[] = []
  for (const t of targets) {
    const doc = (await db.collection(t.collection).findOne(t.filter)) as Record<string, unknown> | null
    out.push({ ...t, doc })
  }
  return out
}

/** Restores `before` for each target; refuses if any doc changed since `after`. */
export async function restoreSnapshots(before: Snapshot[], after: Snapshot[]): Promise<void> {
  const db = mongoose.connection.db
  if (!db) throw new Error('Database not connected')
  for (const a of after) {
    const now = await db.collection(a.collection).findOne(a.filter)
    if (!sameDoc(now, a.doc)) {
      throw new Error(
        `Can't undo: ${a.collection} ${JSON.stringify(redact(a.filter))} changed again after this change. ` +
          'Look at it now and make a new change instead.',
      )
    }
  }
  for (const b of before) {
    const c = db.collection(b.collection)
    if (b.doc) await c.replaceOne(b.filter, b.doc, { upsert: true })
    else await c.deleteOne(b.filter)
  }
}

// ── The registry and wrapper ────────────────────────────────────────────────

export interface WriteRegistry {
  handlers: Map<string, Handler>
  specs: Record<string, WriteSpec>
  auth: McpAuth
  site: string
}

function previewText(change: McpChange, before: Snapshot[] | undefined, undoNote?: string) {
  return jsonResult({
    change_id: change.id,
    status: 'preview',
    summary: change.summary,
    tool: change.tool,
    args: shorten(redact(JSON.parse(change.argsJson))),
    current: before?.length
      ? before.map((s) => ({ collection: s.collection, doc: s.doc ? shorten(redact(s.doc)) : null }))
      : undefined,
    undo: undoNote ?? 'available after apply',
    expiresAt: change.expiresAt,
    next:
      'Nothing has changed yet. Show this preview to the person and ask if they are sure. ' +
      'Only after they say yes in a new message, call apply_change with this change_id and confirm: true.',
  })
}

/**
 * Patches server.registerTool so every tool named in `specs` saves a preview
 * instead of running, and every other tool is marked read-only for clients.
 * Call before any register*Tools.
 */
export function installWriteGuard(server: McpServer, registry: WriteRegistry): void {
  const original = server.registerTool.bind(server) as (
    name: string,
    config: Record<string, unknown>,
    cb: Handler,
  ) => ReturnType<McpServer['registerTool']>

  const patched = (name: string, config: Record<string, unknown>, cb: Handler) => {
    const spec = registry.specs[name]
    const given = (config['annotations'] as ToolAnnotations | undefined) ?? {}
    if (!spec) {
      return original(name, { ...config, annotations: { readOnlyHint: true, ...given } }, cb)
    }
    registry.handlers.set(name, cb)
    const description =
      `${String(config['description'] ?? '')}\n\n` +
      'WRITE (two steps): this call only saves a preview and returns change_id; nothing changes until ' +
      'apply_change(change_id, confirm: true) after the person says yes.'
    const inputSchema = (config['inputSchema'] as Record<string, z.ZodTypeAny> | undefined) ?? {}
    const wrapped: Handler = async (args) => {
      const { request, ...rest } = (args ?? {}) as Record<string, unknown>
      if (!hasScope(registry.auth, 'write')) {
        throw new Error(`API key "${registry.auth.keyName ?? 'unknown'}" is read-only. Use a key with the "write" scope.`)
      }
      if (spec.needsLeads && !hasScope(registry.auth, 'leads')) {
        throw new Error(`API key "${registry.auth.keyName ?? 'unknown'}" can't change lead data. Use a key with the "leads" scope.`)
      }
      await ensureIndexes()
      const targets = spec.targets ? await spec.targets(rest) : []
      const before = targets.length ? await readSnapshots(targets) : undefined
      const now = new Date()
      const change: McpChange = {
        id: `mcp_${crypto.randomBytes(8).toString('hex')}`,
        kind: 'write',
        tool: name,
        argsJson: JSON.stringify(rest),
        summary: spec.summary ? spec.summary(rest) : defaultSummary(name, rest),
        ...(typeof request === 'string' && request.trim() ? { request: request.trim().slice(0, 500) } : {}),
        status: 'preview',
        keyId: registry.auth.keyId ?? '',
        keyName: registry.auth.keyName ?? '',
        site: registry.site,
        createdAt: now,
        expiresAt: new Date(now.getTime() + PREVIEW_TTL_MS),
        ...(before ? { before } : {}),
      }
      await col().insertOne({ ...change })
      const undoNote = spec.noUndo
        ? `not available: ${spec.noUndo}`
        : spec.targets || spec.created
          ? 'available after apply (undo_change)'
          : 'not available for this tool'
      return previewText(change, before, undoNote)
    }
    return original(
      name,
      {
        ...config,
        description,
        inputSchema: {
          ...inputSchema,
          request: z
            .string()
            .max(500)
            .optional()
            .describe("The person's own words asking for this change (kept on the change log)."),
        },
        annotations: {
          readOnlyHint: false,
          destructiveHint: spec.destructive === true,
          openWorldHint: spec.external === true,
          ...given,
        },
      },
      wrapped,
    )
  }
  ;(server as unknown as { registerTool: typeof patched }).registerTool = patched
}

function publicChange(c: McpChange, full = false) {
  return {
    change_id: c.id,
    kind: c.kind,
    tool: c.tool,
    summary: c.summary,
    status: c.status,
    request: c.request,
    key: c.keyName,
    site: c.site,
    createdAt: c.createdAt,
    appliedAt: c.appliedAt,
    expiresAt: c.status === 'preview' ? c.expiresAt : undefined,
    undoOf: c.undoOf,
    undoneBy: c.undoneBy,
    error: c.error,
    ...(full
      ? {
          args: shorten(redact(JSON.parse(c.argsJson || '{}'))),
          before: c.before?.map((s) => ({ collection: s.collection, doc: s.doc ? shorten(redact(s.doc)) : null })),
          after: c.after?.map((s) => ({ collection: s.collection, doc: s.doc ? shorten(redact(s.doc)) : null })),
          result: c.resultPreview,
        }
      : {}),
  }
}

/**
 * Marks a change failed. When the tool wrote part of its work before failing, the docs
 * before and after are kept so undo_change can still put things back.
 */
async function markFailed(
  id: string,
  message: string,
  targets: SnapshotTarget[],
  before: Snapshot[],
  noUndo: boolean,
): Promise<void> {
  const set: Partial<McpChange> = { status: 'failed', error: message.slice(0, 1000), appliedAt: new Date() }
  if (targets.length && !noUndo) {
    const after = await readSnapshots(targets).catch(() => null)
    if (after && after.some((a, i) => !sameDoc(a.doc, before[i]?.doc ?? null))) {
      set.before = before
      set.after = after
      set.error = `${set.error} (some of it was written: undo_change can put it back)`
    }
  }
  await col().updateOne({ id }, { $set: set })
}

async function claim(id: string, keyId: string): Promise<McpChange> {
  const claimed = await col().findOneAndUpdate(
    { id, status: 'preview', expiresAt: { $gt: new Date() }, keyId },
    { $set: { status: 'applying' } },
    { returnDocument: 'after' },
  )
  if (claimed) return claimed
  const existing = await col().findOne({ id })
  if (!existing) throw new Error(`No change ${id}`)
  if (existing.keyId !== keyId) throw new Error('This preview was made with a different API key; preview it again with this key.')
  if (existing.status !== 'preview') throw new Error(`This change is already ${existing.status}`)
  throw new Error('This preview expired (previews last 1 hour). Call the tool again for a fresh preview.')
}

/** Registers list_changes, get_change, apply_change, cancel_change, undo_change. */
/** Tools whose change log shows lead data: hidden from keys without the "leads" scope. */
function leadToolsHiddenFrom(registry: WriteRegistry): string[] {
  if (hasScope(registry.auth, 'leads')) return []
  return Object.entries(registry.specs)
    .filter(([, spec]) => spec.needsLeads)
    .map(([name]) => name)
}

export function registerChangeTools(server: McpServer, registry: WriteRegistry): void {
  const { auth } = registry

  server.registerTool(
    'list_changes',
    {
      title: 'List changes made through MCP',
      description:
        'The change log: every previewed, applied, failed, cancelled and undone write made through this MCP ' +
        '(180 days), newest first, with who asked and their words. Filter by status or tool.',
      inputSchema: {
        status: z.enum(['preview', 'applying', 'applied', 'failed', 'cancelled']).optional(),
        tool: z.string().optional(),
        limit: z.number().int().min(1).max(200).optional(),
      },
    },
    async ({ status, tool, limit }) => {
      await ensureIndexes()
      const filter: Record<string, unknown> = {}
      if (status) filter['status'] = status
      const hidden = leadToolsHiddenFrom(registry)
      if (tool) filter['tool'] = hidden.includes(tool) ? '__none__' : tool
      else if (hidden.length) filter['tool'] = { $nin: hidden }
      const rows = await col().find(filter).sort({ createdAt: -1 }).limit(clampLimit(limit, 50, 200)).toArray()
      return jsonResult({ count: rows.length, changes: rows.map((r) => publicChange(r)) })
    },
  )

  server.registerTool(
    'get_change',
    {
      title: 'Get one change',
      description: 'One change with its arguments, the docs before and after, and the result.',
      inputSchema: { change_id: z.string() },
    },
    async ({ change_id }) => {
      const row = await col().findOne({ id: change_id })
      if (!row || leadToolsHiddenFrom(registry).includes(row.tool)) throw new Error(`No change ${change_id}`)
      return jsonResult(publicChange(row, true))
    },
  )

  server.registerTool(
    'apply_change',
    {
      title: 'Apply a previewed change',
      description:
        'Step 2 of every write. Runs a preview made by a write tool or undo_change. Needs confirm: true, ' +
        'and only after the person saw the preview and said yes in a new message. Never preview and apply ' +
        'in the same turn, and never confirm on the person\'s behalf. Runs once; previews expire after 1 hour.',
      inputSchema: {
        change_id: z.string(),
        confirm: z.boolean().describe('Must be true: the person saw the preview and said yes.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async ({ change_id, confirm }) => {
      if (!hasScope(auth, 'write')) throw new Error('This API key is read-only.')
      if (confirm !== true) throw new Error('apply_change needs confirm: true after the person approved the preview.')
      const change = await claim(change_id, auth.keyId ?? '')
      let targets: SnapshotTarget[] = []
      let before: Snapshot[] = []
      let noUndo = false
      try {
        if (change.kind === 'undo') {
          const original = await col().findOne({ id: change.undoOf! })
          if (!original?.before || !original.after) throw new Error('The original change has no snapshots to undo')
          if (original.undoneBy) throw new Error(`Already undone by ${original.undoneBy}`)
          // Neighborhood pages: rebuild the live pages on both sides of the undo.
          const pageIds = original.before
            .filter((t) => t.collection === NeighborhoodPageModel.collection.collectionName)
            .map((t) => t.filter['_id'])
          const was = pageIds.length ? await neighborhoodPagePaths(pageIds) : []
          await restoreSnapshots(original.before, original.after)
          if (pageIds.length) await rebuildWebPages([...was, ...(await neighborhoodPagePaths(pageIds))])
          const appliedAt = new Date()
          await col().updateOne({ id: change.id }, { $set: { status: 'applied', appliedAt } })
          await col().updateOne({ id: original.id }, { $set: { undoneBy: change.id } })
          return jsonResult({ change_id: change.id, status: 'applied', summary: change.summary })
        }

        const handler = registry.handlers.get(change.tool)
        if (!handler) throw new Error(`Tool ${change.tool} is not available on this server`)
        const spec = registry.specs[change.tool] ?? {}
        const args = JSON.parse(change.argsJson) as Record<string, unknown>
        // Re-read the docs right before writing so undo restores what was really there.
        targets = spec.targets ? await spec.targets(args) : []
        before = targets.length ? await readSnapshots(targets) : []
        noUndo = Boolean(spec.noUndo)
        const result = await handler(args, {})
        if (result.isError) {
          const text = result.content?.[0]?.type === 'text' ? result.content[0].text : 'failed'
          await markFailed(change.id, text, targets, before, noUndo)
          return result
        }
        const createdTargets = spec.created ? spec.created(resultJson(result)) : []
        const after = await readSnapshots([...targets, ...createdTargets])
        const fullBefore = [...before, ...createdTargets.map((t) => ({ ...t, doc: null }))]
        const appliedAt = new Date()
        const text = result.content?.[0]?.type === 'text' ? result.content[0].text : ''
        await col().updateOne(
          { id: change.id },
          {
            $set: {
              status: 'applied',
              appliedAt,
              ...(fullBefore.length && !spec.noUndo ? { before: fullBefore, after } : {}),
              resultPreview: JSON.stringify(redact(resultJson(result) ?? text)).slice(0, 4000),
            },
          },
        )
        return {
          ...result,
          content: [
            ...(result.content ?? []),
            {
              type: 'text' as const,
              text: JSON.stringify({
                change_id: change.id,
                status: 'applied',
                undo: fullBefore.length && !spec.noUndo ? 'undo_change can reverse this' : spec.noUndo ?? 'not available',
              }),
            },
          ],
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        await markFailed(change.id, message, targets, before, noUndo)
        throw err
      }
    },
  )

  server.registerTool(
    'cancel_change',
    {
      title: 'Cancel a preview',
      description: 'Cancels a change that is still a preview (nothing was changed).',
      inputSchema: { change_id: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ change_id }) => {
      if (!hasScope(auth, 'write')) throw new Error('This API key is read-only.')
      const r = await col().updateOne(
        { id: change_id, status: 'preview', keyId: auth.keyId ?? '' },
        { $set: { status: 'cancelled' } },
      )
      if (!r.matchedCount) throw new Error('Only a preview made with this API key can be cancelled')
      return jsonResult({ change_id, status: 'cancelled' })
    },
  )

  server.registerTool(
    'undo_change',
    {
      title: 'Preview undoing a change',
      description:
        'Previews putting back the docs as they were before an applied change. Writes nothing: apply it with ' +
        'apply_change(change_id, confirm: true) after the person says yes. Refused when the docs changed again since.',
      inputSchema: {
        change_id: z.string(),
        request: z.string().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ change_id, request }) => {
      if (!hasScope(auth, 'write')) throw new Error('This API key is read-only.')
      const original = await col().findOne({ id: change_id })
      if (!original || leadToolsHiddenFrom(registry).includes(original.tool)) throw new Error(`No change ${change_id}`)
      // A failed change can still have written part of its work: it keeps snapshots only then.
      if (original.status !== 'applied' && !(original.status === 'failed' && original.before)) {
        throw new Error('Only an applied change can be undone')
      }
      if (original.undoneBy) throw new Error(`Already undone by ${original.undoneBy}`)
      if (!original.before || !original.after) {
        throw new Error(`${original.tool} changes can't be undone from here${registry.specs[original.tool]?.noUndo ? `: ${registry.specs[original.tool]!.noUndo}` : ''}`)
      }
      const db = mongoose.connection.db!
      const conflicts: string[] = []
      for (const a of original.after) {
        const now = await db.collection(a.collection).findOne(a.filter)
        if (!sameDoc(now, a.doc)) conflicts.push(a.collection)
      }
      if (conflicts.length) throw new Error(`Can't undo: ${conflicts.join(', ')} changed again after this change.`)
      await ensureIndexes()
      const now = new Date()
      const change: McpChange = {
        id: `mcp_${crypto.randomBytes(8).toString('hex')}`,
        kind: 'undo',
        tool: original.tool,
        argsJson: '{}',
        summary: `Undo: ${original.summary}`,
        ...(request?.trim() ? { request: request.trim() } : {}),
        status: 'preview',
        keyId: auth.keyId ?? '',
        keyName: auth.keyName ?? '',
        site: registry.site,
        createdAt: now,
        expiresAt: new Date(now.getTime() + PREVIEW_TTL_MS),
        undoOf: original.id,
      }
      await col().insertOne({ ...change })
      return jsonResult({
        change_id: change.id,
        status: 'preview',
        summary: change.summary,
        willRestore: original.before.map((s) => ({
          collection: s.collection,
          doc: s.doc ? shorten(redact(s.doc)) : '(delete: it did not exist before)',
        })),
        expiresAt: change.expiresAt,
        next: 'Show this to the person. Only after they say yes, call apply_change with this change_id and confirm: true.',
      })
    },
  )
}
