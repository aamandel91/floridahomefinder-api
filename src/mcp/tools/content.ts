import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import mongoose from 'mongoose'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { AreaModel } from '../../models/Area.js'
import { ClubModel } from '../../models/Club.js'
import { BlogModel } from '../../models/Blog.js'
import { BlogRepository } from '../../repository/blogs.js'
import { BlogService } from '../../services/blogs.js'
import { TeamMemberModel } from '../../models/TeamMember.js'
import { MlsSubdivisionGroupModel } from '../../models/MlsSubdivisionGroup.js'
import type { McpContext } from '../context.js'
import { buildClubPagePreview } from '../../lib/clubPagePreview.js'
import { resolveClubDocumentUrl } from '../../lib/clubDocumentStorage.js'
import {
  composeLivingGuideContent,
  splitLivingGuideContent,
} from '../../lib/livingGuideBlocks.js'
import { ClubsRepository } from '../../repository/clubs.js'
import { ClubWritesService } from '../../services/clubWrites.js'
import type { ClubDocument } from '../../types/clubContent.js'
import { buildClubCreateInput, buildClubUpdateInput } from './mcpClubWrites.js'
import {
  jsonResult,
  assertWrite,
  slugify,
  clampLimit,
  clubMcpSelect,
  resolveSubdivisionGroups,
  trimClubForMcp,
  type McpAuth,
} from './helpers.js'

const repliersFiltersShape = {
  city: z.array(z.string()).optional(),
  area: z.array(z.string()).optional(),
  neighborhood: z.array(z.string()).optional(),
  zip: z.array(z.string()).optional(),
  map: z.array(z.array(z.array(z.number()))).optional(),
  minPrice: z.number().optional(),
  maxPrice: z.number().optional(),
  minBeds: z.number().optional(),
  maxBeds: z.number().optional(),
  minBaths: z.number().optional(),
  maxBaths: z.number().optional(),
  class: z.array(z.string()).optional(),
  propertyType: z.array(z.string()).optional(),
  status: z.array(z.string()).optional(),
  sortBy: z.string().optional(),
}

const polygonShape = z
  .array(z.array(z.array(z.number())))
  .describe('GeoJSON-style rings: [[ [lng, lat], … ]]')

const areaFields = {
  name: z.string().min(2),
  slug: z.string().optional().describe('URL slug; auto-generated from name when omitted'),
  description: z.string().optional(),
  imageUrl: z.string().optional(),
  guideContent: z.string().optional(),
  guideTitle: z.string().optional(),
  features: z.array(z.string()).optional(),
  boundary: polygonShape.optional(),
  excludeBoundary: polygonShape.optional(),
  repliersFilters: z.object(repliersFiltersShape).optional(),
  featured: z.boolean().optional(),
  orderIndex: z.number().optional(),
  status: z.enum(['draft', 'published']).optional(),
  metaTitle: z.string().optional(),
  metaDescription: z.string().optional(),
}

async function resolveByIdOrSlug<T>(
  model: { findOne: Function; findById: Function },
  idOrSlug: string,
): Promise<T | null> {
  if (mongoose.Types.ObjectId.isValid(idOrSlug)) {
    const byId = await model.findById(idOrSlug).lean()
    if (byId) return byId as T
  }
  return (await model.findOne({ slug: idOrSlug.toLowerCase() }).lean()) as T | null
}

function notFound(what: string): never {
  throw new Error(`${what} not found (looked up by id and slug)`)
}

export function registerContentTools(server: McpServer, ctx: McpContext, auth: McpAuth): void {
  const actor = () => `mcp:${auth.keyName ?? 'api-key'}`

  // ══ Areas (admin panel → Areas) ═══════════════════════════════════════════

  server.registerTool(
    'list_areas',
    {
      title: 'List areas',
      description: 'Lists area pages (top-level community guides, /area/{slug}).',
      inputSchema: {
        status: z.enum(['draft', 'published']).optional(),
        featured: z.boolean().optional(),
        limit: z.number().optional(),
      },
    },
    async ({ status, featured, limit }) => {
      const query: Record<string, unknown> = {}
      if (status) query.status = status
      if (featured !== undefined) query.featured = featured
      const areas = await AreaModel.find(query)
        .sort({ orderIndex: 1, name: 1 })
        .limit(clampLimit(limit, 100, 500))
        .lean()
      return jsonResult({ count: areas.length, areas })
    },
  )

  server.registerTool(
    'get_area',
    {
      title: 'Get area',
      description: 'Gets one area by Mongo id or slug.',
      inputSchema: { id_or_slug: z.string() },
    },
    async ({ id_or_slug }) => {
      const area = await resolveByIdOrSlug(AreaModel, id_or_slug)
      if (!area) notFound('Area')
      return jsonResult(area)
    },
  )

  server.registerTool(
    'create_area',
    {
      title: 'Create area',
      description:
        'Creates an area page. repliersFilters scope which MLS listings belong to the area; ' +
        'boundary/excludePolygon refine it geographically. Starts as draft unless status is set.',
      inputSchema: areaFields,
    },
    async (input) => {
      assertWrite(auth)
      const slug = input.slug ? slugify(input.slug) : slugify(input.name)
      const existing = await AreaModel.findOne({ slug })
      if (existing) throw new Error(`An area with slug "${slug}" already exists`)
      const area = await AreaModel.create({ ...input, slug, status: input.status ?? 'draft' })
      return jsonResult(area)
    },
  )

  server.registerTool(
    'update_area',
    {
      title: 'Update area',
      description: 'Partially updates an area. Only provided fields are changed.',
      inputSchema: {
        id_or_slug: z.string(),
        updates: z.object(areaFields).partial(),
      },
    },
    async ({ id_or_slug, updates }) => {
      assertWrite(auth)
      const area = await resolveByIdOrSlug<{ _id: unknown }>(AreaModel, id_or_slug)
      if (!area) notFound('Area')
      if (updates.slug) updates.slug = slugify(updates.slug)
      const updated = await AreaModel.findByIdAndUpdate(area._id, updates, { returnDocument: 'after' }).lean()
      return jsonResult(updated)
    },
  )

  server.registerTool(
    'delete_area',
    {
      title: 'Delete area',
      description: 'Permanently deletes an area page.',
      inputSchema: { id_or_slug: z.string() },
    },
    async ({ id_or_slug }) => {
      assertWrite(auth)
      const area = await resolveByIdOrSlug<{ _id: unknown }>(AreaModel, id_or_slug)
      if (!area) notFound('Area')
      await AreaModel.findByIdAndDelete(area._id)
      return jsonResult({ success: true })
    },
  )

  // ══ Clubs (admin panel → Clubs) ═══════════════════════════════════════════

  const clubKeyFactsShape = {
    location: z.string().optional(),
    established: z.string().optional(),
    developer: z.string().optional(),
    homesCount: z.string().optional(),
    neighborhoodsCount: z.string().optional(),
    homeTypes: z.string().optional(),
    priceRange: z.string().optional(),
    membership: z.string().optional(),
    initiation: z.string().optional(),
    annualDues: z.string().optional(),
    hoaFee: z.string().optional(),
    security: z.string().optional(),
    golf: z.string().optional(),
    schools: z.string().optional(),
  }

  const clubStructuredFields = {
    aiSummary: z.string().optional().describe('Short AI-style overview shown in the hero section'),
    keyFacts: z.object(clubKeyFactsShape).optional().describe('Key facts grid (same keys as admin editor)'),
    highlights: z
      .array(z.object({ title: z.string(), subtitle: z.string().optional() }))
      .optional()
      .describe('Highlight cards with title and optional subtitle'),
    faqs: z
      .array(z.object({ question: z.string(), answer: z.string() }))
      .optional()
      .describe('FAQ list; drives FAQPage JSON-LD on the club page'),
    feeRows: z
      .array(
        z.object({
          fee: z.string(),
          amount: z.string().optional(),
          frequency: z.string().optional(),
          notes: z.string().optional(),
        }),
      )
      .optional()
      .describe('Fee table rows; fee is required per row (rows with empty fee are ignored in admin)'),
    feesVerifiedOn: z
      .string()
      .optional()
      .describe(
        'Date fees were verified (YYYY-MM-DD or ISO). Shown on the public fees section as “Fees last verified …”.',
      ),
    feesSource: z.string().optional().describe('Attribution for fee data'),
    prosCons: z
      .object({
        pros: z.array(z.string()).optional(),
        cons: z.array(z.string()).optional(),
      })
      .optional()
      .describe('Pros and cons bullet lists for the living guide section'),
    bestFor: z.string().optional().describe('Who this community is best for (living guide)'),
    videos: z
      .array(
        z.object({
          url: z.string(),
          title: z.string().optional(),
          transcript: z.string().optional(),
          chapters: z
            .array(z.object({ label: z.string(), seconds: z.number().optional() }))
            .optional(),
        }),
      )
      .optional()
      .describe('Video tour embeds (Vimeo, YouTube, MP4 URL) — same shape as admin Media tab'),
    videoUrl: z
      .string()
      .optional()
      .describe(
        'Shortcut for one tour video (e.g. Vimeo link). Stored as videos[0]; use empty string to clear videos.',
      ),
    videoTitle: z.string().optional().describe('Optional title when setting videoUrl'),
  }

  const clubFields = {
    name: z.string().min(2),
    area: z.string().optional().describe('Parent area id or slug (required on create)'),
    slug: z.string().optional(),
    description: z.string().optional(),
    imageUrl: z.string().optional(),
    guideContent: z.string().optional(),
    guideTitle: z.string().optional(),
    amenities: z.array(z.string()).optional(),
    boundary: polygonShape.optional(),
    excludeBoundary: polygonShape.optional(),
    repliersFilters: z.object(repliersFiltersShape).optional(),
    tier: z.union([z.literal(1), z.literal(2), z.null()]).optional()
      .describe('SEO priority tier: 1 flagship, 2 secondary, null unclassified'),
    membershipRequired: z
      .enum(['mandatory', 'optional', 'social-required'])
      .optional()
      .describe('Whether golf/country club membership is required to live in the community'),
    membershipType: z
      .enum(['equity', 'non-equity', 'member-owned'])
      .optional()
      .describe('Membership structure (equity, non-equity, or member-owned)'),
    duesRange: z.string().optional(),
    featured: z.boolean().optional(),
    orderIndex: z.number().optional(),
    status: z.enum(['draft', 'published']).optional(),
    metaTitle: z
      .string()
      .optional()
      .describe(
        'SEO title. If it ends with "| YYYY Fees" or "| YYYY-YY Fees", the site rewrites that suffix from feesVerifiedOn (e.g. "| 2026-27 Fees").',
      ),
    metaDescription: z.string().optional(),
    subdivisions: z.array(z.string()).optional()
      .describe('Subdivision labels (exact) or group ids to assign to this club. Additive — never detaches; use unassign_club_subdivisions to remove.'),
    ...clubStructuredFields,
  }

  /**
   * Assigns subdivision labels to a club after a create/update. Reports
   * per-label outcome, including labels pulled from another club.
   */
  async function assignSubdivisionsToClub(clubId: string, refs: string[]) {
    const { found, missing } = await resolveSubdivisionGroups(refs)
    const assigned: Array<{ label: string; id: string; movedFromOtherClub: boolean }> = []
    for (const g of found) {
      const movedFromOtherClub = Boolean(g.clubId && g.clubId !== clubId)
      await ctx.curation.updateGroup(g.id, { clubId }, actor())
      assigned.push({ label: g.label, id: g.id, movedFromOtherClub })
    }
    return { assigned, missing }
  }

  const clubsRepo = new ClubsRepository()
  const clubWrites = new ClubWritesService(clubsRepo)
  const mcpWriteMeta = () => ({ actor: actor(), source: 'mcp' as const })

  const clubResponseMode = z
    .enum(['summary', 'full'])
    .optional()
    .describe(
      'Response size: summary (default) omits boundary and excludeBoundary; full returns the complete document.',
    )

  async function resolveAreaId(areaRef: string): Promise<mongoose.Types.ObjectId> {
    const area = await resolveByIdOrSlug<{ _id: mongoose.Types.ObjectId }>(AreaModel, areaRef)
    if (!area) throw new Error(`Parent area "${areaRef}" not found`)
    return area._id
  }

  server.registerTool(
    'list_clubs',
    {
      title: 'List clubs',
      description: 'Lists country-club community pages (/club/{slug}).',
      inputSchema: {
        status: z.enum(['draft', 'published']).optional(),
        area: z.string().optional().describe('Filter by parent area id or slug'),
        featured: z.boolean().optional(),
        limit: z.number().optional(),
        response: clubResponseMode,
      },
    },
    async ({ status, area, featured, limit, response }) => {
      const query: Record<string, unknown> = {}
      if (status) query.status = status
      if (featured !== undefined) query.featured = featured
      if (area) query.areaId = await resolveAreaId(area)
      const select = clubMcpSelect(response)
      let finder = ClubModel.find(query).sort({ orderIndex: 1, name: 1 }).limit(clampLimit(limit, 100, 500))
      if (select) finder = finder.select(select) as typeof finder
      const clubs = await finder.lean()
      return jsonResult({
        count: clubs.length,
        clubs: clubs.map((c) => trimClubForMcp(c as unknown as Record<string, unknown>, response)),
      })
    },
  )

  server.registerTool(
    'get_club',
    {
      title: 'Get club',
      description: 'Gets one club by Mongo id or slug.',
      inputSchema: { id_or_slug: z.string(), response: clubResponseMode },
    },
    async ({ id_or_slug, response }) => {
      const select = clubMcpSelect(response)
      let finder = mongoose.Types.ObjectId.isValid(id_or_slug)
        ? ClubModel.findById(id_or_slug)
        : ClubModel.findOne({ slug: id_or_slug.toLowerCase() })
      if (select) finder = finder.select(select) as typeof finder
      const club = (await finder.lean()) as unknown as Record<string, unknown> | null
      if (!club) notFound('Club')
      return jsonResult(trimClubForMcp(club, response))
    },
  )

  server.registerTool(
    'preview_club',
    {
      title: 'Preview club page',
      description:
        'Returns server-rendered preview HTML and JSON-LD for a club (draft or published) without ' +
        'fetching the live site — use to QA copy and schema after MCP edits. HTML applies the same ' +
        'placeholder scrubbing as the public page; gated document URLs are redacted.',
      inputSchema: { id_or_slug: z.string().describe('Club Mongo id or slug') },
    },
    async ({ id_or_slug }) => {
      let club =
        mongoose.Types.ObjectId.isValid(id_or_slug) ? await clubsRepo.getClubById(id_or_slug) : null
      if (!club) club = await clubsRepo.getClubBySlug(id_or_slug.toLowerCase())
      if (!club) notFound('Club')
      const area = await AreaModel.findById(club.areaId).select('name slug').lean()
      const city =
        area && area.slug
          ? { name: String(area.name), slug: String(area.slug) }
          : null
      return jsonResult(buildClubPagePreview(club, city))
    },
  )

  server.registerTool(
    'create_club',
    {
      title: 'Create club',
      description:
        'Creates a club page under a parent area. Starts as draft unless status is set. ' +
        'Pass subdivisions (exact labels or group ids) to assign subdivision labels to ' +
        'the club in the same call.',
      inputSchema: { ...clubFields, response: clubResponseMode },
    },
    async (input) => {
      assertWrite(auth)
      if (!input.area) throw new Error('area (id or slug) is required to create a club')
      const { area: areaRef, subdivisions, response } = input
      const createInput = buildClubCreateInput(
        input as unknown as Record<string, unknown>,
        String(await resolveAreaId(areaRef)),
      )
      const existing = await ClubModel.findOne({ slug: createInput.slug || slugify(createInput.name) })
      if (existing) {
        throw new Error(`A club with slug "${createInput.slug || slugify(createInput.name)}" already exists`)
      }
      const club = await clubWrites.createClub(createInput, mcpWriteMeta())
      const subdivisionAssignment = subdivisions?.length
        ? await assignSubdivisionsToClub(club.id, subdivisions)
        : undefined
      return jsonResult({
        ...trimClubForMcp(club as unknown as Record<string, unknown>, response),
        subdivisionAssignment,
      })
    },
  )

  server.registerTool(
    'update_club',
    {
      title: 'Update club',
      description:
        'Partially updates a club. Only provided fields are changed. subdivisions (exact ' +
        'labels or group ids) are assigned additively — use unassign_club_subdivisions to ' +
        'detach labels.',
      inputSchema: {
        id_or_slug: z.string(),
        updates: z.object(clubFields).partial(),
        response: clubResponseMode,
      },
    },
    async ({ id_or_slug, updates, response }) => {
      assertWrite(auth)
      const club = await resolveByIdOrSlug<{ _id: unknown }>(ClubModel, id_or_slug)
      if (!club) notFound('Club')
      const { area: areaRef, subdivisions } = updates
      const patch = buildClubUpdateInput(updates as unknown as Record<string, unknown>, {
        areaId: areaRef ? String(await resolveAreaId(areaRef)) : undefined,
        tool: 'update_club',
      })
      const updated = await clubWrites.updateClub(String(club._id), patch, mcpWriteMeta())
      if (!updated) notFound('Club')
      const subdivisionAssignment = subdivisions?.length
        ? await assignSubdivisionsToClub(String(club._id), subdivisions)
        : undefined
      return jsonResult({
        ...trimClubForMcp(updated as unknown as Record<string, unknown>, response),
        subdivisionAssignment,
      })
    },
  )

  server.registerTool(
    'delete_club',
    {
      title: 'Delete club',
      description: 'Permanently deletes a club page.',
      inputSchema: { id_or_slug: z.string() },
    },
    async ({ id_or_slug }) => {
      assertWrite(auth)
      const club = await resolveByIdOrSlug<{ _id: unknown }>(ClubModel, id_or_slug)
      if (!club) notFound('Club')
      await ClubModel.findByIdAndDelete(club._id)
      return jsonResult({ success: true })
    },
  )

  server.registerTool(
    'add_club_document',
    {
      title: 'Add club document',
      description:
        'Appends a PDF or file to the club page documents list (same shape as the admin editor). ' +
        'Public documents are downloadable on the page; gated documents appear behind the lead form ' +
        '(URLs are not exposed on the public club API). Provide url for an already-hosted HTTPS file, ' +
        'or file_base64 + file_name to upload (PDF, image, or MP4; max 15MB).',
      inputSchema: {
        id_or_slug: z.string().describe('Club Mongo id or slug'),
        title: z.string().min(1),
        access: z.enum(['public', 'gated']).default('public'),
        url: z.string().optional().describe('HTTPS URL when the file is already hosted'),
        file_base64: z
          .string()
          .optional()
          .describe('Base64 file content (optional data: URL prefix). Requires Cloudinary on the server.'),
        file_name: z
          .string()
          .optional()
          .describe('Original filename with extension (required when using file_base64)'),
        category: z.string().optional(),
        summary: z.string().optional(),
      },
    },
    async ({ id_or_slug, title, access, url, file_base64, file_name, category, summary }) => {
      assertWrite(auth)
      if (!url?.trim() && !file_base64?.trim()) {
        throw new Error('Provide url or file_base64')
      }
      if (file_base64?.trim() && !file_name?.trim()) {
        throw new Error('file_name is required when using file_base64')
      }
      const club = await resolveByIdOrSlug<{ _id: mongoose.Types.ObjectId; documents?: ClubDocument[] }>(
        ClubModel,
        id_or_slug,
      )
      if (!club) notFound('Club')
      const clubId = String(club._id)
      const { url: resolvedUrl, fileSize } = await resolveClubDocumentUrl(
        clubId,
        url,
        file_base64,
        file_name,
      )
      const doc: ClubDocument = {
        id: randomUUID(),
        title: title.trim(),
        url: resolvedUrl,
        access,
        updatedAt: new Date().toISOString().slice(0, 10),
        ...(category?.trim() ? { category: category.trim() } : {}),
        ...(summary?.trim() ? { summary: summary.trim() } : {}),
        ...(fileSize ? { fileSize } : {}),
      }
      const documents = [...(club.documents ?? []), doc]
      const updated = await clubWrites.updateClub(clubId, { documents }, mcpWriteMeta())
      if (!updated) notFound('Club')
      return jsonResult({
        clubId,
        slug: updated.slug,
        name: updated.name,
        added: doc,
        documentCount: documents.length,
      })
    },
  )

  server.registerTool(
    'set_club_living_guide',
    {
      title: 'Set club living guide blocks',
      description:
        'Builds guideContent HTML from lifestyle / homes / nearby fragments (same H3 questions as ' +
        'composeLivingGuideContent / admin Living panel). Only provided blocks are replaced; others ' +
        'are kept from the existing guide.',
      inputSchema: {
        id_or_slug: z.string(),
        lifestyle: z.string().optional().describe('HTML for “What is it like to live in …?”'),
        homes: z.string().optional().describe('HTML for “What types of homes …?”'),
        nearby: z.string().optional().describe('HTML for “Where is … and what is nearby?”'),
        response: clubResponseMode,
      },
    },
    async ({ id_or_slug, lifestyle, homes, nearby, response }) => {
      assertWrite(auth)
      if (lifestyle === undefined && homes === undefined && nearby === undefined) {
        throw new Error('Provide at least one of lifestyle, homes, or nearby')
      }
      const club = await resolveByIdOrSlug<{
        _id: mongoose.Types.ObjectId
        name: string
        guideContent?: string
      }>(ClubModel, id_or_slug)
      if (!club) notFound('Club')
      const blocks = splitLivingGuideContent(club.guideContent, club.name)
      if (lifestyle !== undefined) blocks.lifestyle = lifestyle
      if (homes !== undefined) blocks.homes = homes
      if (nearby !== undefined) blocks.nearby = nearby
      const guideContent = composeLivingGuideContent(blocks, club.name)
      const updated = await clubWrites.updateClub(
        String(club._id),
        buildClubUpdateInput({ guideContent }, { tool: 'set_club_living_guide' }),
        mcpWriteMeta(),
      )
      if (!updated) notFound('Club')
      return jsonResult(trimClubForMcp(updated as unknown as Record<string, unknown>, response))
    },
  )

  server.registerTool(
    'list_club_revisions',
    {
      title: 'List club revisions',
      description:
        'Lists recent club content snapshots (before each MCP/admin save). Use restore_club_revision to undo.',
      inputSchema: {
        id_or_slug: z.string(),
        limit: z.number().optional().describe('Max revisions (default 10, max 50)'),
      },
    },
    async ({ id_or_slug, limit }) => {
      const club = await resolveByIdOrSlug<{ _id: mongoose.Types.ObjectId; slug: string; name: string }>(
        ClubModel,
        id_or_slug,
      )
      if (!club) notFound('Club')
      const revisions = await clubWrites.listRevisions(String(club._id), limit ?? 10)
      return jsonResult({
        clubId: String(club._id),
        slug: club.slug,
        name: club.name,
        count: revisions.length,
        revisions,
      })
    },
  )

  server.registerTool(
    'restore_club_revision',
    {
      title: 'Restore club revision',
      description:
        'Restores a prior club snapshot from list_club_revisions. Saves the current document as a ' +
        'new revision first, then applies the snapshot (slug/id unchanged).',
      inputSchema: {
        id_or_slug: z.string(),
        revision_id: z.string(),
        response: clubResponseMode,
      },
    },
    async ({ id_or_slug, revision_id, response }) => {
      assertWrite(auth)
      const club = await resolveByIdOrSlug<{ _id: mongoose.Types.ObjectId }>(ClubModel, id_or_slug)
      if (!club) notFound('Club')
      const restored = await clubWrites.restoreRevision(
        String(club._id),
        revision_id,
        mcpWriteMeta(),
      )
      if (!restored) throw new Error('Revision not found for this club')
      return jsonResult(trimClubForMcp(restored as unknown as Record<string, unknown>, response))
    },
  )

  server.registerTool(
    'bulk_update_clubs',
    {
      title: 'Bulk update clubs',
      description:
        'Applies a different partial update per club (max 25). Each entry uses the same rules as ' +
        'update_club. Failures are reported per row; other clubs still update.',
      inputSchema: {
        clubs: z
          .array(
            z.object({
              id_or_slug: z.string(),
              updates: z.object(clubFields).partial(),
            }),
          )
          .min(1)
          .max(25),
        response: clubResponseMode,
      },
    },
    async ({ clubs, response }) => {
      assertWrite(auth)
      const results: Array<{
        id_or_slug: string
        ok: boolean
        slug?: string
        error?: string
        club?: Record<string, unknown>
      }> = []
      for (const entry of clubs) {
        try {
          const club = await resolveByIdOrSlug<{ _id: unknown }>(ClubModel, entry.id_or_slug)
          if (!club) throw new Error('Club not found')
          const { area: areaRef, subdivisions } = entry.updates
          const patch = buildClubUpdateInput(entry.updates as unknown as Record<string, unknown>, {
            areaId: areaRef ? String(await resolveAreaId(areaRef)) : undefined,
            tool: 'bulk_update_clubs',
          })
          const updated = await clubWrites.updateClub(String(club._id), patch, mcpWriteMeta())
          if (!updated) throw new Error('Club not found')
          if (subdivisions?.length) {
            await assignSubdivisionsToClub(String(club._id), subdivisions)
          }
          results.push({
            id_or_slug: entry.id_or_slug,
            ok: true,
            slug: updated.slug,
            club: trimClubForMcp(updated as unknown as Record<string, unknown>, response),
          })
        } catch (err) {
          results.push({
            id_or_slug: entry.id_or_slug,
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          })
        }
      }
      const succeeded = results.filter((r) => r.ok).length
      return jsonResult({
        total: results.length,
        succeeded,
        failed: results.length - succeeded,
        results,
      })
    },
  )

  // ── Club ↔ subdivision labels ─────────────────────────────────────────────
  // A subdivision label belongs to at most one club; the club page links to
  // each label whose page is published (/{city}/{club}/{subdivision}).

  server.registerTool(
    'list_club_subdivisions',
    {
      title: 'List club subdivision labels',
      description:
        'Lists the subdivision labels assigned to a club (with raw spellings, cities, ' +
        'listing counts) plus the published subdivision pages the public club page ' +
        'currently links to.',
      inputSchema: { id_or_slug: z.string().describe('Club Mongo id or slug') },
    },
    async ({ id_or_slug }) => {
      const club = await resolveByIdOrSlug<{ _id: mongoose.Types.ObjectId; name: string; slug: string }>(
        ClubModel,
        id_or_slug,
      )
      if (!club) notFound('Club')
      const clubId = String(club._id)
      const [groups, publishedPages] = await Promise.all([
        MlsSubdivisionGroupModel.find({ clubId: club._id }).sort({ label: 1 }).lean(),
        ctx.curation.listByClub(clubId),
      ])
      return jsonResult({
        club: { id: clubId, name: club.name, slug: club.slug },
        labelCount: groups.length,
        labels: groups.map((g) => ({
          id: String(g._id),
          label: g.label,
          raw: g.raw,
          cities: g.cities ?? [],
          confidence: g.confidence,
          hidden: Boolean(g.hidden),
          activeCount: g.activeCount ?? 0,
        })),
        publishedPages,
      })
    },
  )

  server.registerTool(
    'assign_club_subdivisions',
    {
      title: 'Assign subdivision labels to a club',
      description:
        'Assigns subdivision labels (exact labels or group ids) to a club. A label ' +
        'belongs to at most one club — one assigned elsewhere is moved here. The move ' +
        'syncs the subdivision page too, so the club page link and the nested ' +
        '/{city}/{club}/{slug} URL follow the assignment.',
      inputSchema: {
        id_or_slug: z.string().describe('Club Mongo id or slug'),
        labels: z.array(z.string()).min(1).describe('Exact labels or group ids'),
      },
    },
    async ({ id_or_slug, labels }) => {
      assertWrite(auth)
      const club = await resolveByIdOrSlug<{ _id: mongoose.Types.ObjectId }>(ClubModel, id_or_slug)
      if (!club) notFound('Club')
      const clubId = String(club._id)
      const result = await assignSubdivisionsToClub(clubId, labels)
      return jsonResult({ clubId, ...result })
    },
  )

  server.registerTool(
    'unassign_club_subdivisions',
    {
      title: 'Remove subdivision labels from a club',
      description:
        'Detaches subdivision labels (exact labels or group ids) from a club. Labels ' +
        'not currently assigned to this club are reported as skipped, never moved. ' +
        'Detaching removes the label from the club and its club-page link section; ' +
        'the label itself and its picker chip are untouched.',
      inputSchema: {
        id_or_slug: z.string().describe('Club Mongo id or slug'),
        labels: z.array(z.string()).min(1).describe('Exact labels or group ids'),
      },
    },
    async ({ id_or_slug, labels }) => {
      assertWrite(auth)
      const club = await resolveByIdOrSlug<{ _id: mongoose.Types.ObjectId }>(ClubModel, id_or_slug)
      if (!club) notFound('Club')
      const clubId = String(club._id)
      const { found, missing } = await resolveSubdivisionGroups(labels)
      const removed: Array<{ label: string; id: string }> = []
      const skipped: Array<{ label: string; id: string; reason: string }> = []
      for (const g of found) {
        if (g.clubId !== clubId) {
          skipped.push({
            label: g.label,
            id: g.id,
            reason: g.clubId ? 'assigned to a different club' : 'not assigned to any club',
          })
          continue
        }
        await ctx.curation.updateGroup(g.id, { clubId: null }, actor())
        removed.push({ label: g.label, id: g.id })
      }
      return jsonResult({ clubId, removed, skipped, missing })
    },
  )

  // ══ Blogs (admin panel → Blog) ════════════════════════════════════════════

  server.registerTool(
    'list_blogs',
    {
      title: 'List blog posts',
      description: 'Lists blog posts with optional filters. Includes drafts (unlike the public API).',
      inputSchema: {
        status: z.enum(['draft', 'published']).optional(),
        search: z.string().optional().describe('Substring match on title/description'),
        tag: z.string().optional(),
        category: z.string().optional(),
        limit: z.number().optional(),
        offset: z.number().optional(),
      },
    },
    async ({ status, search, tag, category, limit, offset }) => {
      const query: Record<string, unknown> = {}
      if (status) query.status = status
      if (tag) query.tags = tag
      if (category) query.categories = category
      if (search) {
        const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i')
        query.$or = [{ title: rx }, { description: rx }]
      }
      const lim = clampLimit(limit, 25, 100)
      const [blogs, total] = await Promise.all([
        BlogModel.find(query)
          .select('-content')
          .sort({ publishedAt: -1, createdAt: -1 })
          .skip(offset ?? 0)
          .limit(lim)
          .lean(),
        BlogModel.countDocuments(query),
      ])
      return jsonResult({ total, count: blogs.length, blogs })
    },
  )

  server.registerTool(
    'get_blog',
    {
      title: 'Get blog post',
      description: 'Gets one blog post (full content) by Mongo id or slug.',
      inputSchema: { id_or_slug: z.string() },
    },
    async ({ id_or_slug }) => {
      const blog = await resolveByIdOrSlug(BlogModel, id_or_slug)
      if (!blog) notFound('Blog post')
      return jsonResult(blog)
    },
  )

  /** FAQ text goes into JSON-LD as is: no tags and no '<' that could close the script. */
  const plainText = (v: string) => v.replace(/<[^>]*>/g, ' ').replace(/</g, '').replace(/\s+/g, ' ').trim()
  const cleanFaq = (faq: { question: string; answer: string }[]) =>
    faq.map((f) => ({ question: plainText(f.question), answer: plainText(f.answer) })).filter((f) => f.question && f.answer)
  const blogFields = {
    title: z.string().min(3).max(200),
    description: z.string().min(10).max(500),
    content: z.string().min(50).describe('Full HTML/Markdown body'),
    slug: z.string().optional(),
    status: z.enum(['draft', 'published']).optional(),
    tags: z.array(z.string()).optional().describe('Slugs, e.g. boca-raton, market-update. A city slug puts the post on that city page.'),
    categories: z.array(z.string()).optional(),
    metaTitle: z.string().max(60).optional(),
    metaDescription: z.string().max(160).optional(),
    metaKeywords: z.array(z.string()).optional(),
    featuredImageUrl: z.string().url().optional(),
    authorName: z.string().max(100).optional().describe('Byline shown on the post, e.g. "Andy Mandel"'),
    authorEmail: z.string().email().optional(),
    faq: z
      .array(z.object({ question: z.string().min(3).max(300), answer: z.string().min(3).max(2000) }))
      .max(20)
      .optional()
      .describe('Questions and answers shown as FAQ rich results (FAQPage schema). Plain text, no HTML. Put the FAQ here, not as a script in content.'),
  }

  // Same rules as the admin editor: unique slug, publish date, AI auto-tagging.
  const blogRepo = new BlogRepository()
  const blogService = new BlogService(blogRepo)
  /** Background AI tagging, as the admin editor gets after a save. */
  const autoTag = (slug: string) => {
    void blogRepo
      .getBlogBySlug(slug)
      .then((b) => (b ? blogService.runAutoTag(b) : undefined))
      .catch((err) => console.error('[mcp blog] auto-tag failed', err))
  }

  server.registerTool(
    'create_blog',
    {
      title: 'Create blog post',
      description:
        'Creates a blog post. Slug auto-generates from the title. When status is "published", ' +
        'publishedAt is set automatically.',
      inputSchema: blogFields,
    },
    async (input) => {
      assertWrite(auth)
      const created = await blogService.createBlog({
        title: input.title,
        description: input.description,
        content: input.content,
        slug: input.slug ?? null,
        status: input.status ?? 'draft',
        tags: input.tags,
        categories: input.categories,
        meta_title: input.metaTitle,
        meta_description: input.metaDescription,
        meta_keywords: input.metaKeywords,
        ...(input.featuredImageUrl ? { featured_image_url: input.featuredImageUrl } : {}),
        author_name: input.authorName ?? null,
        author_email: (input.authorEmail ?? actor()).toLowerCase(),
        ...(input.faq ? { faq: cleanFaq(input.faq as { question: string; answer: string }[]) } : {}),
      })
      return jsonResult(await BlogModel.findOne({ slug: created.slug }).lean())
    },
  )

  server.registerTool(
    'update_blog',
    {
      title: 'Update blog post',
      description: 'Partially updates a blog post. Only provided fields are changed.',
      inputSchema: {
        id_or_slug: z.string(),
        updates: z.object(blogFields).partial(),
      },
    },
    async ({ id_or_slug, updates }) => {
      assertWrite(auth)
      const blog = await resolveByIdOrSlug<{ _id: unknown; status: string; publishedAt?: Date }>(BlogModel, id_or_slug)
      if (!blog) notFound('Blog post')
      const patch: Record<string, unknown> = { ...updates }
      delete patch.authorEmail // authorship is immutable via this tool
      if (updates.faq) patch.faq = cleanFaq(updates.faq as { question: string; answer: string }[])
      if (patch.slug) patch.slug = await blogRepo.uniqueSlug(String(patch.slug), String(blog._id))
      if (patch.status === 'published' && blog.status !== 'published' && !blog.publishedAt) {
        patch.publishedAt = new Date()
      }
      const updated = await BlogModel.findByIdAndUpdate(blog._id, patch, { returnDocument: 'after' }).lean<{ slug: string }>()
      if (updated && (updates.title !== undefined || updates.content !== undefined)) autoTag(updated.slug)
      return jsonResult(updated)
    },
  )

  server.registerTool(
    'publish_blog',
    {
      title: 'Publish blog post',
      description: 'Marks a draft as published and stamps publishedAt.',
      inputSchema: { id_or_slug: z.string() },
    },
    async ({ id_or_slug }) => {
      assertWrite(auth)
      const blog = await resolveByIdOrSlug<{ _id: unknown }>(BlogModel, id_or_slug)
      if (!blog) notFound('Blog post')
      const updated = await BlogModel.findByIdAndUpdate(
        blog._id,
        { status: 'published', publishedAt: new Date() },
        { returnDocument: 'after' },
      ).lean()
      return jsonResult(updated)
    },
  )

  server.registerTool(
    'delete_blog',
    {
      title: 'Delete blog post',
      description: 'Permanently deletes a blog post.',
      inputSchema: { id_or_slug: z.string() },
    },
    async ({ id_or_slug }) => {
      assertWrite(auth)
      const blog = await resolveByIdOrSlug<{ _id: unknown }>(BlogModel, id_or_slug)
      if (!blog) notFound('Blog post')
      await BlogModel.findByIdAndDelete(blog._id)
      return jsonResult({ success: true })
    },
  )

  // ══ Team members (admin panel → Team) ═════════════════════════════════════

  const teamFields = {
    full_name: z.string().min(2),
    slug: z.string().optional(),
    tenant_scope: z.enum(['countryclub', 'floridahomefinder', 'both']).optional(),
    title: z.string().optional(),
    license_number: z.string().optional(),
    headshot_url: z.string().optional(),
    bio: z.string().optional(),
    phone_e164: z.string().optional().describe('E.164, e.g. +15615550123'),
    email: z.string().email().optional(),
    languages: z.array(z.string()).optional(),
    service_area_city_slugs: z.array(z.string()).optional(),
    club_slugs: z.array(z.string()).optional(),
    social_links: z.record(z.string(), z.string()).optional(),
    repliers_agent_ids: z.array(z.string()).optional(),
    sort_order: z.number().optional(),
    active: z.boolean().optional(),
  }

  server.registerTool(
    'list_team_members',
    {
      title: 'List team members',
      description: 'Lists team members shown on /team pages.',
      inputSchema: {
        active: z.boolean().optional(),
        tenant: z.enum(['countryclub', 'floridahomefinder']).optional()
          .describe('Matches members scoped to this tenant or "both"'),
      },
    },
    async ({ active, tenant }) => {
      const query: Record<string, unknown> = {}
      if (active !== undefined) query.active = active
      if (tenant) query.tenantScope = { $in: [tenant, 'both'] }
      const members = await TeamMemberModel.find(query).sort({ sortOrder: 1, fullName: 1 }).lean()
      return jsonResult({ count: members.length, members })
    },
  )

  server.registerTool(
    'create_team_member',
    {
      title: 'Create team member',
      description: 'Adds a team member. Slug auto-generates from the full name.',
      inputSchema: teamFields,
    },
    async (input) => {
      assertWrite(auth)
      const { full_name, ...rest } = input
      const slug = input.slug ? slugify(input.slug) : slugify(full_name)
      const existing = await TeamMemberModel.findOne({ slug })
      if (existing) throw new Error(`A team member with slug "${slug}" already exists`)
      const created = await TeamMemberModel.create({
        ...rest,
        fullName: full_name,
        slug,
        tenantScope: input.tenant_scope ?? 'both',
      })
      return jsonResult(created)
    },
  )

  server.registerTool(
    'update_team_member',
    {
      title: 'Update team member',
      description: 'Partially updates a team member (by Mongo id). Only provided fields change.',
      inputSchema: {
        id: z.string().describe('Mongo id of the team member'),
        updates: z.object(teamFields).partial(),
      },
    },
    async ({ id, updates }) => {
      assertWrite(auth)
      const { full_name, ...rest } = updates
      const patch: Record<string, unknown> = { ...rest }
      if (full_name) patch.fullName = full_name
      if (updates.slug) patch.slug = slugify(updates.slug)
      if (updates.tenant_scope) patch.tenantScope = updates.tenant_scope
      const updated = await TeamMemberModel.findByIdAndUpdate(id, patch, { returnDocument: 'after' }).lean()
      if (!updated) notFound('Team member')
      return jsonResult(updated)
    },
  )

  server.registerTool(
    'delete_team_member',
    {
      title: 'Delete team member',
      description: 'Permanently removes a team member.',
      inputSchema: { id: z.string() },
    },
    async ({ id }) => {
      assertWrite(auth)
      const deleted = await TeamMemberModel.findByIdAndDelete(id)
      if (!deleted) notFound('Team member')
      return jsonResult({ success: true })
    },
  )
}
