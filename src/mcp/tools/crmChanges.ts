import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import config from '../../config.js'
import {
  CRM_CHANGE_ACTIONS,
  applyCrmChange,
  cancelCrmChange,
  getCrmChange,
  listCrmChanges,
  previewCrmChange,
  previewCrmChangeByEmail,
  previewUndo,
  type CrmChange,
} from '../../services/crmChanges.js'
import { listTagNames } from '../../services/suresend.js'
import type { McpContext } from '../context.js'
import { jsonResult, assertLeads, assertWrite, clampLimit, type McpAuth } from './helpers.js'

/**
 * SureSend changes over MCP (Ruuster crm_change_* parity), on the same
 * crm_changes log the admin Who to Call page uses:
 *   crm_change_preview → show it → person says yes → crm_change_apply(confirm: true)
 * Tags, call tasks and notes only. Nobody is deleted, merged or messaged.
 */
export function registerCrmChangeTools(server: McpServer, _ctx: McpContext, auth: McpAuth): void {
  const createdBy = () => `mcp:${auth.keyName ?? 'api-key'} (${auth.keyId ?? 'stdio'})`
  const canWrite = () => {
    assertWrite(auth)
    assertLeads(auth)
    if (!config.suresend.apiToken) throw new Error('SureSend is not connected on this server (SURESEND_API_TOKEN).')
  }
  const mine = async (id: string): Promise<CrmChange> => {
    const change = await getCrmChange(id)
    if (!change) throw new Error(`No change ${id}`)
    if (change.createdBy !== createdBy()) {
      throw new Error('This change was previewed by someone else (admin page or another key). Preview it again here.')
    }
    return change
  }
  const show = (c: CrmChange) => ({
    change_id: c.id,
    status: c.status,
    summary: c.summary,
    action: c.action,
    tag: c.tag,
    title: c.title,
    body: c.body,
    request: c.request,
    people: c.people,
    createdBy: c.createdBy,
    createdAt: c.createdAt,
    expiresAt: c.status === 'preview' ? c.expiresAt : undefined,
    appliedAt: c.appliedAt,
    results: c.results,
    undoOf: c.undoOf,
  })

  server.registerTool(
    'crm_change_preview',
    {
      title: 'Preview a SureSend change (step 1)',
      description:
        'Previews adding or removing a tag, creating a call task (due next business day 9 AM) or adding a note ' +
        'for up to 200 people. Writes nothing. Pick people by emails (any lead in SureSend; Do Not Contact pond ' +
        'leads are skipped and listed) or by personIds from who_to_call. Pass request = the person\'s own words. ' +
        'Then show the preview, ask "Are you sure?", and only after a yes in a new message call crm_change_apply.',
      inputSchema: {
        action: z.enum(CRM_CHANGE_ACTIONS),
        emails: z.array(z.string().email()).max(200).optional(),
        personIds: z.array(z.string()).max(200).optional().describe('SureSend person ids from the latest who_to_call list'),
        tag: z.string().optional().describe('add_tag / remove_tag: an existing SureSend tag name'),
        title: z.string().max(200).optional().describe('call_task: task name; note: subject'),
        body: z.string().max(4000).optional().describe('note: body'),
        request: z.string().max(500).optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ emails, personIds, ...rest }) => {
      canWrite()
      if (!!emails?.length === !!personIds?.length) throw new Error('Pass emails or personIds (one of them).')
      if ((rest.action === 'add_tag' || rest.action === 'remove_tag') && rest.tag) {
        const tags = await listTagNames().catch(() => null)
        if (tags && !tags.some((t) => t.toLowerCase() === rest.tag!.trim().toLowerCase())) {
          throw new Error(`"${rest.tag}" is not a SureSend tag. Existing tags include: ${tags.slice(0, 40).join(', ')}`)
        }
      }
      if (emails?.length) {
        const { change, skipped } = await previewCrmChangeByEmail({ ...rest, emails }, createdBy())
        return jsonResult({ ...show(change), skipped, next: 'Show this preview and ask "Are you sure?". Apply only after a yes.' })
      }
      const change = await previewCrmChange({ ...rest, personIds }, createdBy())
      return jsonResult({ ...show(change), next: 'Show this preview and ask "Are you sure?". Apply only after a yes.' })
    },
  )

  server.registerTool(
    'crm_change_apply',
    {
      title: 'Apply a SureSend change (step 2)',
      description:
        'Applies a preview from crm_change_preview or crm_change_undo. Needs confirm: true, and only after the ' +
        'person saw the preview and said yes in a new message. Never in the same turn as the preview. Runs once; ' +
        'previews expire after 1 hour. Returns the result for each person.',
      inputSchema: { change_id: z.string(), confirm: z.boolean() },
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    },
    async ({ change_id, confirm }) => {
      canWrite()
      await mine(change_id)
      const applied = await applyCrmChange(change_id, confirm)
      const failed = (applied.results || []).filter((r) => !r.ok).length
      return jsonResult({ ...show(applied), failed })
    },
  )

  server.registerTool(
    'crm_change_cancel',
    {
      title: 'Cancel a SureSend change preview',
      description: 'Cancels a SureSend change that is still a preview.',
      inputSchema: { change_id: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ change_id }) => {
      canWrite()
      await mine(change_id)
      await cancelCrmChange(change_id)
      return jsonResult({ change_id, status: 'cancelled' })
    },
  )

  server.registerTool(
    'crm_change_undo',
    {
      title: 'Preview undoing a tag change',
      description:
        'Previews the opposite of an applied tag change (remove the tag it added, or add back the tag it removed) ' +
        'for the people it changed. Writes nothing; apply with crm_change_apply after a yes. Tasks and notes are ' +
        'removed in SureSend itself.',
      inputSchema: { change_id: z.string() },
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
    },
    async ({ change_id }) => {
      canWrite()
      const change = await previewUndo(change_id, createdBy())
      return jsonResult({ ...show(change), next: 'Show this preview and ask "Are you sure?". Apply only after a yes.' })
    },
  )

  server.registerTool(
    'crm_changes_list',
    {
      title: 'SureSend change log',
      description:
        'Every SureSend change made from Who to Call or MCP (180 days): who asked, their words, status and result ' +
        'per person. Pass change_id for one change.',
      inputSchema: { change_id: z.string().optional(), limit: z.number().int().min(1).max(200).optional() },
    },
    async ({ change_id, limit }) => {
      assertLeads(auth)
      if (change_id) {
        const c = await getCrmChange(change_id)
        if (!c) throw new Error(`No change ${change_id}`)
        return jsonResult(show(c))
      }
      const rows = await listCrmChanges(clampLimit(limit, 50, 200))
      return jsonResult({ count: rows.length, changes: rows.map(show) })
    },
  )
}
