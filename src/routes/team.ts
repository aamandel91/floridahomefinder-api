import { Router, Request, Response, NextFunction } from 'express'
import { requireAdminApi } from '../middleware/auth.js'
import { ApiError } from '../lib/errors.js'
import { TeamMemberModel, type ITeamMember, type TeamTenantScope } from '../models/TeamMember.js'
import {
  createTeamMemberSchema,
  listTeamSchema,
  teamSlugSchema,
  updateTeamMemberSchema,
} from '../validate/team.js'
import { syncTeamFromSureSend } from '../services/teamSureSendSync.js'

const router = Router()

function slugify(fullName: string): string {
  return fullName
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function emptyToNull(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed ? trimmed : null
}

export function formatTeamMember(doc: ITeamMember | Record<string, unknown>) {
  const row = doc as ITeamMember
  const updated = row.updatedAt ? new Date(row.updatedAt).toISOString() : new Date().toISOString()
  return {
    id: String((row as unknown as { id?: unknown }).id ?? (row as unknown as { _id?: unknown })._id),
    tenant_scope: row.tenantScope,
    slug: row.slug,
    full_name: row.fullName,
    title: row.title ?? '',
    license_number: row.licenseNumber ?? '',
    headshot_url: row.headshotUrl ?? null,
    bio: row.bio ?? null,
    phone_e164: row.phoneE164 ?? null,
    email: row.email ?? null,
    languages: row.languages ?? [],
    service_area_city_slugs: row.serviceAreaCitySlugs ?? [],
    club_slugs: row.clubSlugs ?? [],
    social_links: row.socialLinks ?? {},
    repliers_agent_ids: row.repliersAgentIds ?? [],
    /** Name and email follow SureSend nightly (services/teamSureSendSync.ts). */
    suresend_synced: Boolean(row.suresendUserId),
    sort_order: row.sortOrder ?? 0,
    active: row.active !== false,
    updated_at: updated,
  }
}

function toDocument(value: Record<string, unknown>, slug: string) {
  return {
    tenantScope: (value.tenant_scope as TeamTenantScope) ?? 'both',
    slug,
    fullName: String(value.full_name ?? ''),
    title: typeof value.title === 'string' ? value.title : '',
    licenseNumber: typeof value.license_number === 'string' ? value.license_number : '',
    headshotUrl: emptyToNull(value.headshot_url),
    bio: emptyToNull(value.bio),
    phoneE164: emptyToNull(value.phone_e164),
    email: emptyToNull(value.email),
    languages: (value.languages as string[]) ?? [],
    serviceAreaCitySlugs: (value.service_area_city_slugs as string[]) ?? [],
    clubSlugs: (value.club_slugs as string[]) ?? [],
    socialLinks: (value.social_links as Record<string, string>) ?? {},
    repliersAgentIds: (value.repliers_agent_ids as string[]) ?? [],
    sortOrder: typeof value.sort_order === 'number' ? value.sort_order : 0,
    active: value.active !== false,
  }
}

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = listTeamSchema.validate(req.query)
    if (error) return res.status(400).json({ message: error.message })

    const query: Record<string, unknown> = {}
    if (value.active !== undefined) query.active = value.active
    if (value.tenant) query.tenantScope = { $in: [value.tenant, 'both'] }

    const members = await TeamMemberModel.find(query).sort({ sortOrder: 1, fullName: 1 })
    res.json({ members: members.map((member) => formatTeamMember(member)) })
  } catch (err) {
    next(err)
  }
})

router.get('/slug/:slug', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = teamSlugSchema.validate(req.params)
    if (error) return res.status(400).json({ message: error.message })

    const member = await TeamMemberModel.findOne({ slug: value.slug })
    if (!member) throw new ApiError('Team member not found', 404)
    res.json(formatTeamMember(member))
  } catch (err) {
    next(err)
  }
})

/** Admin: pull the roster from SureSend now. { dryRun: true } lists changes only. */
router.post('/sync-suresend', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await syncTeamFromSureSend({ dryRun: req.body?.dryRun === true }))
  } catch (err) {
    next(err)
  }
})

router.post('/', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = createTeamMemberSchema.validate(req.body)
    if (error) return res.status(400).json({ message: error.message })

    const slug = value.slug || slugify(value.full_name)
    if (!slug) return res.status(400).json({ message: 'A name or slug is required' })

    const existing = await TeamMemberModel.findOne({ slug })
    if (existing) return res.status(409).json({ message: 'A team member with this slug already exists' })

    const created = await TeamMemberModel.create(toDocument(value, slug))
    res.status(201).json(formatTeamMember(created))
  } catch (err) {
    next(err)
  }
})

router.patch('/:id', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = updateTeamMemberSchema.validate(req.body)
    if (error) return res.status(400).json({ message: error.message })

    const current = await TeamMemberModel.findById(req.params.id)
    if (!current) throw new ApiError('Team member not found', 404)

    const slug = value.slug || (value.full_name ? slugify(value.full_name) : current.slug)
    if (slug !== current.slug && (await TeamMemberModel.exists({ slug, _id: { $ne: current._id } }))) {
      return res.status(409).json({ message: 'Another team member already uses this URL slug' })
    }
    const nextDoc = toDocument(
      {
        tenant_scope: value.tenant_scope ?? current.tenantScope,
        full_name: value.full_name ?? current.fullName,
        title: value.title ?? current.title,
        license_number: value.license_number ?? current.licenseNumber,
        headshot_url: value.headshot_url ?? current.headshotUrl,
        bio: value.bio ?? current.bio,
        phone_e164: value.phone_e164 ?? current.phoneE164,
        email: value.email ?? current.email,
        languages: value.languages ?? current.languages,
        service_area_city_slugs: value.service_area_city_slugs ?? current.serviceAreaCitySlugs,
        club_slugs: value.club_slugs ?? current.clubSlugs,
        social_links: value.social_links ?? current.socialLinks,
        repliers_agent_ids: value.repliers_agent_ids ?? current.repliersAgentIds,
        sort_order: value.sort_order ?? current.sortOrder,
        active: value.active ?? current.active,
      },
      slug,
    )

    const updated = await TeamMemberModel.findByIdAndUpdate(current.id, nextDoc, { returnDocument: 'after' })
    if (!updated) throw new ApiError('Team member not found', 404)
    res.json(formatTeamMember(updated))
  } catch (err) {
    next(err)
  }
})

router.delete('/:id', requireAdminApi, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const deleted = await TeamMemberModel.findByIdAndDelete(req.params.id)
    if (!deleted) throw new ApiError('Team member not found', 404)
    res.json({ success: true })
  } catch (err) {
    next(err)
  }
})

export default router
