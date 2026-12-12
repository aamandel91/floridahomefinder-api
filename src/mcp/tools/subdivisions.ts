import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { McpContext } from '../context.js'
import {
  jsonResult,
  assertWrite,
  clampLimit,
  resolveClubObjectId,
  resolveSubdivisionGroups,
  type McpAuth,
} from './helpers.js'
import {
  MLS_SUBDIVISION_CONFIDENCES,
  MLS_SUBDIVISION_GROUP_SORT_FIELDS,
  MLS_SUBDIVISION_RAW_SORT_FIELDS,
} from '../../services/mlsSubdivisionCuration.js'

const confidenceSchema = z
  .enum(MLS_SUBDIVISION_CONFIDENCES)
  .describe('Provenance/confidence of the grouping')

/** Club reference shared by tools that scope a label to a parent club. */
const clubRefSchema = z
  .string()
  .describe('Parent club, by Mongo id or slug')

/** Resolves a club id-or-slug, throwing a tool error when it does not exist. */
async function requireClubId(ref: string): Promise<string> {
  const oid = await resolveClubObjectId(ref)
  if (!oid) throw new Error(`Club "${ref}" not found (looked up by id and slug)`)
  return String(oid)
}

export function registerSubdivisionTools(server: McpServer, ctx: McpContext, auth: McpAuth): void {
  const { curation } = ctx
  const actor = () => `mcp:${auth.keyName ?? 'api-key'}`

  server.registerTool(
    'list_subdivision_groups',
    {
      title: 'List MLS subdivision groups',
      description:
        'Lists curated subdivision/community groups (admin panel → MLS Subdivisions). Each ' +
        'group maps a clean display label to the raw MLS neighborhood spellings it covers. ' +
        'Use club to see only the labels assigned to one club.',
      inputSchema: {
        hidden: z.boolean().optional().describe('Filter: only hidden / only visible groups'),
        q: z.string().optional().describe('Substring search on label and raw spellings'),
        city: z.string().optional(),
        club: clubRefSchema.optional().describe('Only labels assigned to this club'),
        confidence: confidenceSchema.optional(),
        sortBy: z.enum(MLS_SUBDIVISION_GROUP_SORT_FIELDS).optional(),
        sortDir: z.enum(['asc', 'desc']).optional(),
        limit: z.number().optional(),
        skip: z.number().optional(),
      },
    },
    async ({ hidden, q, city, club, confidence, sortBy, sortDir, limit, skip }) =>
      jsonResult(
        await curation.listGroups({
          hidden,
          q,
          city,
          clubId: club ? await requireClubId(club) : undefined,
          confidence,
          sortBy,
          sortDir,
          limit: clampLimit(limit),
          skip,
        }),
      ),
  )

  server.registerTool(
    'get_subdivision_group',
    {
      title: 'Get MLS subdivision group',
      description:
        'Gets one group by Mongo id or exact label: label, raw spellings, parent club, ' +
        'cities, plus its rich page content (if authored) and the slug its public page ' +
        'would resolve at /{city}/{club}/{slug}.',
      inputSchema: {
        id_or_label: z.string().describe('Group Mongo id or exact label (case-insensitive)'),
      },
    },
    async ({ id_or_label }) => {
      const { found, missing } = await resolveSubdivisionGroups([id_or_label])
      if (!found.length) throw new Error(`Subdivision group "${missing[0]}" not found (looked up by id and label)`)
      const payload = await curation.getGroupContent(found[0].id)
      if (!payload) throw new Error(`Subdivision group "${id_or_label}" not found`)
      return jsonResult(payload)
    },
  )

  server.registerTool(
    'list_subdivision_raw_names',
    {
      title: 'Search raw MLS subdivision spellings',
      description:
        'Typeahead over the raw MLS neighborhood spellings known to the curation map — ' +
        'useful to find every spelling variant before grouping. For the full raw rows ' +
        '(each spelling with its current label), use list_subdivision_raws.',
      inputSchema: {
        q: z.string().min(2).describe('At least 2 characters'),
        limit: z.number().optional(),
      },
    },
    async ({ q, limit }) => jsonResult(await curation.listRawNameOptions({ q, limit: clampLimit(limit, 80, 200) })),
  )

  server.registerTool(
    'list_subdivision_raws',
    {
      title: 'List raw MLS spellings with their labels',
      description:
        'The admin "Raw names" view: one row per raw MLS neighborhood spelling with the ' +
        'label it currently maps to. Use this to audit grouping before moving spellings ' +
        'with move_subdivision_raws or group_subdivision_raws.',
      inputSchema: {
        hidden: z.boolean().optional(),
        q: z.string().optional().describe('Substring search on raw spelling and label'),
        city: z.string().optional(),
        confidence: confidenceSchema.optional(),
        sortBy: z.enum(MLS_SUBDIVISION_RAW_SORT_FIELDS).optional(),
        sortDir: z.enum(['asc', 'desc']).optional(),
        limit: z.number().optional(),
        skip: z.number().optional(),
      },
    },
    async ({ hidden, q, city, confidence, sortBy, sortDir, limit, skip }) =>
      jsonResult(
        await curation.listRaws({
          hidden,
          q,
          city,
          confidence,
          sortBy,
          sortDir,
          limit: clampLimit(limit),
          skip,
        }),
      ),
  )

  server.registerTool(
    'create_subdivision_group',
    {
      title: 'Create MLS subdivision group',
      description:
        'Creates a curated group: a clean label plus the raw MLS spellings that should map ' +
        'to it. Set hidden=true to exclude the subdivision from pickers. Pass club to ' +
        'assign the label to a parent club (its page then lives at /{city}/{club}/{slug}). ' +
        'Note: this does NOT pull spellings out of existing groups — to re-group spellings ' +
        'that already have a label, use group_subdivision_raws instead.',
      inputSchema: {
        label: z.string().min(1).describe('Clean display label, e.g. "Broken Sound"'),
        raw: z.array(z.string()).min(1).describe('Raw MLS spellings, e.g. ["Broken Sound CC", "Broken Sound Country Club"]'),
        cities: z.array(z.string()).optional(),
        club: clubRefSchema.optional(),
        hidden: z.boolean().optional(),
        confidence: confidenceSchema.optional(),
        activeCount: z.number().optional().describe('Known active-listing count'),
      },
    },
    async ({ club, ...input }) => {
      assertWrite(auth)
      const created = await curation.createGroup(
        { ...input, clubId: club ? await requireClubId(club) : undefined },
        actor(),
      )
      return jsonResult(created)
    },
  )

  server.registerTool(
    'update_subdivision_group',
    {
      title: 'Update MLS subdivision group',
      description:
        'Partially updates a curated group. Only provided fields change. Pass club to ' +
        'assign the label to a parent club, or club=null to detach it (the nested ' +
        '/{city}/{club}/{slug} page and the club-page link follow immediately).',
      inputSchema: {
        id: z.string().describe('Group id'),
        label: z.string().optional(),
        raw: z.array(z.string()).optional(),
        cities: z.array(z.string()).optional(),
        club: clubRefSchema.nullable().optional(),
        hidden: z.boolean().optional(),
        confidence: confidenceSchema.optional(),
      },
    },
    async ({ id, club, ...patch }) => {
      assertWrite(auth)
      const clubId =
        club === undefined ? undefined : club === null ? null : await requireClubId(club)
      const updated = await curation.updateGroup(
        id,
        { ...patch, ...(club !== undefined ? { clubId } : {}) },
        actor(),
      )
      if (!updated) throw new Error(`Subdivision group "${id}" not found`)
      return jsonResult(updated)
    },
  )

  server.registerTool(
    'move_subdivision_raws',
    {
      title: 'Move raw spellings into an existing label',
      description:
        'Moves raw MLS spellings into another label (merge semantics): each spelling is ' +
        'removed from whichever group currently holds it, groups left empty are deleted, ' +
        'and the target gains the union of contributing cities. Picker and search reflect ' +
        'the move immediately.',
      inputSchema: {
        target: z.string().describe('Target label (exact) or group id'),
        raw: z.array(z.string()).min(1).describe('Raw MLS spellings to move'),
      },
    },
    async ({ target, raw }) => {
      assertWrite(auth)
      const { found, missing } = await resolveSubdivisionGroups([target])
      if (!found.length) {
        throw new Error(
          `Target label "${missing[0]}" not found. To create a new label from these ` +
            'spellings, use group_subdivision_raws.',
        )
      }
      return jsonResult(await curation.moveRaws(found[0].id, raw, actor()))
    },
  )

  server.registerTool(
    'group_subdivision_raws',
    {
      title: 'Group raw spellings into a (new) label',
      description:
        'Groups raw MLS spellings under a label: pulls each spelling out of its current ' +
        'group (emptied groups are deleted) and creates the label if it does not exist — ' +
        'when it does, the spellings simply move into it. Pass club to assign the label ' +
        'to a parent club in the same step. This is the club page’s "group raw into a ' +
        'label" quick-create.',
      inputSchema: {
        label: z.string().min(1).describe('Label to group under (created when missing)'),
        raw: z.array(z.string()).min(1).describe('Raw MLS spellings to group'),
        club: clubRefSchema.optional(),
      },
    },
    async ({ label, raw, club }) => {
      assertWrite(auth)
      return jsonResult(
        await curation.moveRawsToNewLabel(
          label,
          raw,
          actor(),
          club ? await requireClubId(club) : undefined,
        ),
      )
    },
  )

  server.registerTool(
    'set_subdivisions_hidden_by_raws',
    {
      title: 'Hide/unhide labels by raw spellings',
      description:
        'Bulk hides (or unhides) every label containing at least one of the given raw ' +
        'spellings. Hiding is label-level: unselected spellings sharing a label with a ' +
        'selected one are affected too — the result reports how many labels changed.',
      inputSchema: {
        raw: z.array(z.string()).min(1),
        hidden: z.boolean(),
      },
    },
    async ({ raw, hidden }) => {
      assertWrite(auth)
      return jsonResult(await curation.bulkSetHiddenByRaws(raw, hidden, actor()))
    },
  )

  server.registerTool(
    'delete_subdivision_groups',
    {
      title: 'Delete subdivision labels',
      description:
        'Deletes labels (by exact label or group id). The raw MLS spellings themselves ' +
        'stay in the data and are re-grouped on the next rebuild — only these manual ' +
        'groupings are removed.',
      inputSchema: {
        groups: z.array(z.string()).min(1).describe('Exact labels or group ids'),
      },
    },
    async ({ groups }) => {
      assertWrite(auth)
      const { found, missing } = await resolveSubdivisionGroups(groups)
      const result = found.length
        ? await curation.bulkDeleteGroups(found.map((g) => g.id), actor())
        : { deleted: 0 }
      return jsonResult({
        ...result,
        deletedLabels: found.map((g) => g.label),
        missing,
      })
    },
  )
}
