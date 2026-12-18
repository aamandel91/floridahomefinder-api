import crypto from 'node:crypto'
import { promisify } from 'node:util'
import { Router, Request, Response, NextFunction } from 'express'
import { ApiError } from '../lib/errors.js'
import {
  adminService,
  adminSettingsService,
  listingsService,
  mlsSubdivisionCurationService,
  repliersLocationsService,
} from '../services/instances.js'
import {
  MLS_SUBDIVISION_CONFIDENCES,
  MLS_SUBDIVISION_GROUP_SORT_FIELDS,
  MLS_SUBDIVISION_RAW_SORT_FIELDS,
  type MlsSubdivisionGroupSortField,
  type MlsSubdivisionRawSortField,
} from '../services/mlsSubdivisionCuration.js'
import type { MlsSubdivisionConfidence } from '../types/mlsSubdivisionCuration.js'
import { AdminUserModel } from '../models/AdminUser.js'
import { buildEmailReport } from '../services/emailReport.js'
import { findPersonIdByEmail } from '../services/suresend.js'
import { listReferralAgents } from '../services/referralAgents.js'
import {
  getHiddenPhotoEntries,
  normalizeMls,
  saveHiddenPhotoEntries,
  MAX_HIDDEN_PHOTOS,
} from '../services/hiddenListingPhotos.js'
import { RplStatus } from '../types/repliers.js'
import { ApiKeyModel, API_KEY_SCOPES, type ApiKeyScope } from '../models/ApiKey.js'
import { createApiKey } from '../mcp/apiKeys.js'
import {
  adminCreateAgentBatchSchema,
  adminUpdateAgentSchema,
  adminGetAgentsSchema,
} from '../validate/admin.js'

const scryptAsync = promisify(crypto.scrypt)
const router = Router()

function getAdminService() {
  return adminService
}

function getAdminSettingsService() {
  return adminSettingsService
}

const ADMIN_USER_ROLES = ['admin', 'root']

/** Returns a message when admin-user input is not acceptable. Missing fields are allowed (PATCH). */
export function adminUserInputProblem(input: { email?: string; password?: string; role?: string }): string | null {
  if (input.email !== undefined && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email)) return 'Enter a valid email'
  if (input.password !== undefined && input.password !== '' && input.password.length < 12) return 'Password must be at least 12 characters'
  if (input.role !== undefined && input.role !== '' && !ADMIN_USER_ROLES.includes(input.role)) {
    return `role must be one of: ${ADMIN_USER_ROLES.join(', ')}`
  }
  return null
}

function formatAdminUser(doc: {
  _id?: { toString(): string }
  id?: string
  email: string
  firstName?: string | null
  lastName?: string | null
  role: string
  createdAt?: Date
  updatedAt?: Date
}) {
  return {
    id: String(doc._id ?? doc.id),
    email: doc.email,
    first_name: doc.firstName ?? null,
    last_name: doc.lastName ?? null,
    role: doc.role,
    created_at: doc.createdAt,
    updated_at: doc.updatedAt,
  }
}

router.get('/me', (req: Request, res: Response) => {
  res.json({
    id: req.user?.sub,
    email: req.user?.email,
    role: req.user?.role,
  })
})

/**
 * The SureSend contact page for a lead, found by exact email, so admin can
 * link "Open in SureSend". Looked up on click: leads don't store the id.
 */
router.get('/suresend/person', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const email = typeof req.query.email === 'string' ? req.query.email.trim() : ''
    if (!email) throw new ApiError('email is required', { status: 400 })
    const id = await findPersonIdByEmail(email)
    if (!id) throw new ApiError('No SureSend contact has this email.', { status: 404 })
    res.json({ id, url: `https://suresend.ai/people/${encodeURIComponent(id)}` })
  } catch (err) {
    next(err)
  }
})

router.get('/agents', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = adminGetAgentsSchema.validate({ ...req.query })
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    const adminService = getAdminService()
    res.json(await adminService.getAgents(value))
  } catch (err) {
    next(err)
  }
})

router.post('/agents', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { error, value } = adminCreateAgentBatchSchema.validate([...req.body])
    if (error) {
      return res.status(400).json({ message: error.message })
    }
    const adminService = getAdminService()
    res.json(await adminService.createAgentsBatch(value))
  } catch (err) {
    next(err)
  }
})

router.patch(
  '/agents/:agentId',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { error, value } = adminUpdateAgentSchema.validate({
        ...req.body,
        agentId: req.params.agentId,
      })
      if (error) {
        return res.status(400).json({ message: error.message })
      }
      const adminService = getAdminService()
      res.json(await adminService.updateAgent(value))
    } catch (err) {
      next(err)
    }
  },
)

router.get('/settings', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const adminSettingsService = getAdminSettingsService()
    res.json(await adminSettingsService.getAllSettings())
  } catch (err) {
    next(err)
  }
})

router.get(
  '/settings/:key',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const adminSettingsService = getAdminSettingsService()
      const key = req.params.key
      if (!key) {
        return res.status(400).json({ message: 'Key is required' })
      }
      const setting = await adminSettingsService.getSetting(key)
      if (!setting) {
        throw new ApiError('Setting not found', 404)
      }
      res.json(setting)
    } catch (err) {
      next(err)
    }
  },
)

router.patch(
  '/settings/:key',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const adminSettingsService = getAdminSettingsService()
      const { value } = req.body as { value?: unknown }
      if (value === undefined) {
        return res.status(400).json({ message: 'Value is required' })
      }
      const userEmail = req.user?.email
      const key = req.params.key
      if (!key) {
        return res.status(400).json({ message: 'Key is required' })
      }
      res.json(await adminSettingsService.updateSetting(key, value, userEmail))
    } catch (err) {
      next(err)
    }
  },
)

router.get(
  '/settings/ppc/registration',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const adminSettingsService = getAdminSettingsService()
      res.json(await adminSettingsService.getPpcRegistrationSettings())
    } catch (err) {
      next(err)
    }
  },
)

router.patch(
  '/settings/ppc/registration',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const adminSettingsService = getAdminSettingsService()
      const { enabled, sources, viewThreshold } = req.body as {
        enabled?: boolean
        sources?: unknown
        viewThreshold?: number
      }
      if (enabled === undefined || !sources || viewThreshold === undefined) {
        return res.status(400).json({
          message: 'enabled, sources, and viewThreshold are required',
        })
      }
      const userEmail = req.user?.email
      res.json(
        await adminSettingsService.updatePpcRegistrationSettings(
          { enabled, sources: sources as string[], viewThreshold },
          userEmail,
        ),
      )
    } catch (err) {
      next(err)
    }
  },
)

router.get(
  '/settings/organic/registration',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const adminSettingsService = getAdminSettingsService()
      res.json(await adminSettingsService.getOrganicRegistrationSettings())
    } catch (err) {
      next(err)
    }
  },
)

router.patch(
  '/settings/organic/registration',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const adminSettingsService = getAdminSettingsService()
      const { enabled, viewThreshold } = req.body as {
        enabled?: boolean
        viewThreshold?: number
      }
      if (enabled === undefined || viewThreshold === undefined) {
        return res.status(400).json({
          message: 'enabled and viewThreshold are required',
        })
      }
      const userEmail = req.user?.email
      res.json(
        await adminSettingsService.updateOrganicRegistrationSettings(
          { enabled, viewThreshold },
          userEmail,
        ),
      )
    } catch (err) {
      next(err)
    }
  },
)

router.get('/search-area', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const adminSettingsService = getAdminSettingsService()
    res.json(await adminSettingsService.getSearchAreaConfig())
  } catch (err) {
    next(err)
  }
})

router.put('/search-area', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const adminSettingsService = getAdminSettingsService()
    const body = req.body as {
      selectedCounties?: string[]
      selectedCities?: string[]
      includePolygon?: [number, number][][] | null
      excludePolygon?: [number, number][][] | null
    }
    const userEmail = req.user?.email
    const config = await adminSettingsService.updateSearchAreaConfig(body, userEmail)
    // Bust the city/zip/neighborhood cache so the new scope takes effect immediately
    repliersLocationsService.clearCache()
    res.json(config)
  } catch (err) {
    next(err)
  }
})

// ── MLS subdivision / community curation (search-area scoped) ────────────────

router.get(
  '/mls-subdivision-curation',
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      res.json(await mlsSubdivisionCurationService.getCurationMap())
    } catch (err) {
      next(err)
    }
  }
)

router.get(
  '/mls-subdivision-curation/cities',
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      res.json({ cities: await mlsSubdivisionCurationService.listCityOptions() })
    } catch (err) {
      next(err)
    }
  }
)

router.get(
  '/mls-subdivision-curation/raw-names',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const q = typeof req.query.q === 'string' ? req.query.q : undefined
      const limit = req.query.limit ? Number(req.query.limit) : 80
      res.json(await mlsSubdivisionCurationService.listRawNameOptions({ q, limit }))
    } catch (err) {
      next(err)
    }
  }
)

router.get(
  '/mls-subdivision-curation/groups',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const hidden =
        req.query.hidden === 'true'
          ? true
          : req.query.hidden === 'false'
            ? false
            : undefined
      const q = typeof req.query.q === 'string' ? req.query.q : undefined
      const city = typeof req.query.city === 'string' ? req.query.city : undefined
      const clubId =
        typeof req.query.clubId === 'string' ? req.query.clubId : undefined
      const confidence =
        typeof req.query.confidence === 'string' &&
        (MLS_SUBDIVISION_CONFIDENCES as readonly string[]).includes(
          req.query.confidence
        )
          ? (req.query.confidence as MlsSubdivisionConfidence)
          : undefined
      const sortBy =
        typeof req.query.sortBy === 'string' &&
        (MLS_SUBDIVISION_GROUP_SORT_FIELDS as readonly string[]).includes(
          req.query.sortBy
        )
          ? (req.query.sortBy as MlsSubdivisionGroupSortField)
          : undefined
      const sortDir =
        req.query.sortDir === 'asc'
          ? ('asc' as const)
          : req.query.sortDir === 'desc'
            ? ('desc' as const)
            : undefined
      const limit = req.query.limit ? Number(req.query.limit) : 50
      const skip = req.query.skip ? Number(req.query.skip) : 0
      const manualOnly = req.query.manualOnly === 'true'
      res.json(
        await mlsSubdivisionCurationService.listGroups({
          hidden,
          q,
          city,
          clubId,
          confidence,
          manualOnly,
          sortBy,
          sortDir,
          limit,
          skip,
        })
      )
    } catch (err) {
      next(err)
    }
  }
)

router.get(
  '/mls-subdivision-curation/raws',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const hidden =
        req.query.hidden === 'true'
          ? true
          : req.query.hidden === 'false'
            ? false
            : undefined
      const q = typeof req.query.q === 'string' ? req.query.q : undefined
      const city = typeof req.query.city === 'string' ? req.query.city : undefined
      const confidence =
        typeof req.query.confidence === 'string' &&
        (MLS_SUBDIVISION_CONFIDENCES as readonly string[]).includes(
          req.query.confidence
        )
          ? (req.query.confidence as MlsSubdivisionConfidence)
          : undefined
      const sortBy =
        typeof req.query.sortBy === 'string' &&
        (MLS_SUBDIVISION_RAW_SORT_FIELDS as readonly string[]).includes(
          req.query.sortBy
        )
          ? (req.query.sortBy as MlsSubdivisionRawSortField)
          : undefined
      const sortDir =
        req.query.sortDir === 'asc'
          ? ('asc' as const)
          : req.query.sortDir === 'desc'
            ? ('desc' as const)
            : undefined
      const limit = req.query.limit ? Number(req.query.limit) : 50
      const skip = req.query.skip ? Number(req.query.skip) : 0
      res.json(
        await mlsSubdivisionCurationService.listRaws({
          hidden,
          q,
          city,
          confidence,
          sortBy,
          sortDir,
          limit,
          skip,
        })
      )
    } catch (err) {
      next(err)
    }
  }
)

router.post(
  '/mls-subdivision-curation/groups/:id/move-raws',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as { raw?: string[] }
      if (!Array.isArray(body.raw) || !body.raw.length) {
        res.status(400).json({ message: 'raw must be a non-empty string array' })
        return
      }
      const result = await mlsSubdivisionCurationService.moveRaws(
        req.params.id,
        body.raw,
        req.user?.email
      )
      if (!result.target) {
        res.status(404).json({ message: 'Target group not found' })
        return
      }
      res.json(result)
    } catch (err) {
      next(err)
    }
  }
)

/**
 * Move raw spellings into a NEW label (choose-label dialog → "Create new").
 * Body: { label: string, raw: string[], clubId?: string | null }
 * clubId assigns the (new or existing) label to a parent club — used by the
 * club page's "group raw into a label" quick-create.
 */
router.post(
  '/mls-subdivision-curation/groups/move-raws-to-new',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as {
        label?: string
        raw?: string[]
        clubId?: string | null
      }
      if (!body.label?.trim() || !Array.isArray(body.raw) || !body.raw.length) {
        res
          .status(400)
          .json({ message: 'label and a non-empty raw array are required' })
        return
      }
      const result = await mlsSubdivisionCurationService.moveRawsToNewLabel(
        body.label,
        body.raw,
        req.user?.email,
        body.clubId
      )
      if (!result.target) {
        res.status(400).json({ message: 'Could not create target label' })
        return
      }
      res.status(result.created ? 201 : 200).json(result)
    } catch (err) {
      next(err)
    }
  }
)

/**
 * Bulk hide/unhide every label containing any of the given raw spellings.
 * Body: { raw: string[], hidden: boolean }
 */
router.post(
  '/mls-subdivision-curation/groups/bulk-hide',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as { raw?: string[]; hidden?: boolean }
      if (!Array.isArray(body.raw) || !body.raw.length) {
        res.status(400).json({ message: 'raw must be a non-empty string array' })
        return
      }
      if (typeof body.hidden !== 'boolean') {
        res.status(400).json({ message: 'hidden must be a boolean' })
        return
      }
      res.json(
        await mlsSubdivisionCurationService.bulkSetHiddenByRaws(
          body.raw,
          body.hidden,
          req.user?.email
        )
      )
    } catch (err) {
      next(err)
    }
  }
)

/** Bulk delete labels. Body: { ids: string[] } */
router.post(
  '/mls-subdivision-curation/groups/bulk-delete',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as { ids?: string[] }
      if (!Array.isArray(body.ids) || !body.ids.length) {
        res.status(400).json({ message: 'ids must be a non-empty string array' })
        return
      }
      res.json(
        await mlsSubdivisionCurationService.bulkDeleteGroups(
          body.ids,
          req.user?.email
        )
      )
    } catch (err) {
      next(err)
    }
  }
)

router.post(
  '/mls-subdivision-curation/preview-raw-rules',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as {
        cities?: string[]
        rawRules?: Array<{ op?: string; value?: string }>
        limit?: number
      }
      res.json(
        await mlsSubdivisionCurationService.previewRawRules({
          cities: body.cities ?? [],
          rawRules: body.rawRules ?? [],
          limit: body.limit,
        })
      )
    } catch (err) {
      next(err)
    }
  }
)

router.post(
  '/mls-subdivision-curation/groups',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as {
        label?: string
        raw?: string[]
        cities?: string[]
        hidden?: boolean
        confidence?: 'rule' | 'llm' | 'reviewed' | 'manual'
        activeCount?: number
        clubId?: string | null
        definitionType?: 'map' | 'rules'
        rawRules?: Array<{ op?: string; value?: string }>
        boundary?: [number, number][][] | null
        excludeBoundary?: [number, number][][] | null
      }
      if (!body.label?.trim()) {
        res.status(400).json({ message: 'label is required' })
        return
      }
      const isMap = body.definitionType === 'map'
      const isRules = body.definitionType === 'rules'
      if (!isMap && !isRules && (!Array.isArray(body.raw) || !body.raw.length)) {
        res.status(400).json({
          message:
            'Provide definitionType map/rules, or at least one raw MLS spelling',
        })
        return
      }
      const created = await mlsSubdivisionCurationService.createGroup(
        {
          label: body.label,
          raw: body.raw,
          cities: body.cities,
          hidden: body.hidden,
          confidence: body.confidence || 'manual',
          activeCount: body.activeCount,
          clubId: body.clubId,
          definitionType: body.definitionType,
          rawRules: body.rawRules,
          boundary: body.boundary,
          excludeBoundary: body.excludeBoundary,
        },
        req.user?.email
      )
      res.status(201).json(created)
    } catch (err) {
      next(err)
    }
  }
)

/** Subdivision page content editor payload (group + content + slug). */
router.get(
  '/mls-subdivision-curation/groups/:id/content',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const result = await mlsSubdivisionCurationService.getGroupContent(
        req.params.id
      )
      if (!result) {
        res.status(404).json({ message: 'Group not found' })
        return
      }
      res.json(result)
    } catch (err) {
      next(err)
    }
  }
)

/** Create/update the rich page content for a group (keyed by slug). */
router.put(
  '/mls-subdivision-curation/groups/:id/content',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as {
        label?: string
        slug?: string
        clubId?: string | null
        cities?: string[]
        description?: string
        imageUrl?: string
        guideTitle?: string
        guideContent?: string
        amenities?: string[]
        boundary?: [number, number][][] | null
        excludeBoundary?: [number, number][][] | null
        featured?: boolean
        status?: 'draft' | 'published'
        orderIndex?: number
        metaTitle?: string
        metaDescription?: string
      }
      const result = await mlsSubdivisionCurationService.upsertGroupContent(
        req.params.id,
        {
          label: body.label ?? '',
          slug: body.slug ?? '',
          clubId: body.clubId,
          cities: Array.isArray(body.cities) ? body.cities : [],
          description: body.description,
          imageUrl: body.imageUrl,
          guideTitle: body.guideTitle,
          guideContent: body.guideContent,
          amenities: body.amenities,
          boundary: body.boundary,
          excludeBoundary: body.excludeBoundary,
          featured: body.featured,
          status: body.status,
          orderIndex: body.orderIndex,
          metaTitle: body.metaTitle,
          metaDescription: body.metaDescription,
        },
        req.user?.email
      )
      if (!result) {
        res.status(404).json({ message: 'Group not found' })
        return
      }
      res.json(result)
    } catch (err) {
      next(err)
    }
  }
)

router.patch(
  '/mls-subdivision-curation/groups/:id',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as {
        label?: string
        raw?: string[]
        cities?: string[]
        hidden?: boolean
        confidence?: 'rule' | 'llm' | 'reviewed' | 'manual'
        /** Assign a parent club (string id) or detach (null). */
        clubId?: string | null
      }
      const updated = await mlsSubdivisionCurationService.updateGroup(
        req.params.id,
        body,
        req.user?.email
      )
      if (!updated) {
        res.status(404).json({ message: 'Group not found' })
        return
      }
      res.json(updated)
    } catch (err) {
      next(err)
    }
  }
)

/**
 * Rebuild from every address.neighborhood in the admin search area.
 * Body: { llm?: boolean, llmLimit?: number } — llm defaults true.
 */
router.post(
  '/mls-subdivision-curation/rebuild',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = (req.body || {}) as { llm?: boolean; llmLimit?: number }
      const map = await mlsSubdivisionCurationService.rebuild({
        llm: body.llm !== false,
        llmLimit: body.llmLimit,
        updatedBy: req.user?.email,
      })
      res.json(map)
    } catch (err) {
      next(err)
    }
  }
)

router.get('/users', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const users = await AdminUserModel.find()
      .select('email firstName lastName role createdAt updatedAt')
      .sort({ createdAt: -1 })
      .lean()
    res.json(users.map(formatAdminUser))
  } catch (err) {
    next(err)
  }
})

// ── MCP API keys (admin panel → MCP Server page) ─────────────────────────────

router.get('/mcp-keys', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const keys = await ApiKeyModel.find()
      .select('name prefix scopes createdBy lastUsedAt revokedAt createdAt')
      .sort({ createdAt: -1 })
      .lean()
    res.json({ keys })
  } catch (err) {
    next(err)
  }
})

router.post('/mcp-keys', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { name, scopes } = req.body as { name?: string; scopes?: string[] }
    if (!name?.trim()) {
      return res.status(400).json({ message: 'name is required' })
    }
    const validScopes = (Array.isArray(scopes) ? scopes : ['read', 'write', 'leads']).filter((s) =>
      API_KEY_SCOPES.includes(s as ApiKeyScope),
    ) as ApiKeyScope[]
    if (!validScopes.length) {
      return res.status(400).json({ message: `scopes must be a subset of: ${API_KEY_SCOPES.join(', ')}` })
    }
    const { doc, plaintext } = await createApiKey(name.trim(), validScopes, req.user?.email)
    // Plaintext is returned exactly once — the UI displays it in a dialog.
    res.status(201).json({
      id: String(doc._id),
      name: doc.name,
      prefix: doc.prefix,
      scopes: doc.scopes,
      createdAt: doc.createdAt,
      plaintext,
    })
  } catch (err) {
    next(err)
  }
})

router.post(
  '/mcp-keys/:id/revoke',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const doc = await ApiKeyModel.findById(req.params.id)
      if (!doc) {
        throw new ApiError('API key not found', 404)
      }
      if (!doc.revokedAt) {
        doc.revokedAt = new Date()
        await doc.save()
      }
      res.json({ success: true, revokedAt: doc.revokedAt })
    } catch (err) {
      next(err)
    }
  },
)

router.post('/users', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, password, first_name, last_name, role } = req.body as {
      email?: string
      password?: string
      first_name?: string
      last_name?: string
      role?: string
    }
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' })
    }
    const problem = adminUserInputProblem({ email, password, role })
    if (problem) return res.status(400).json({ message: problem })

    const existing = await AdminUserModel.findOne({
      email: email.toLowerCase(),
    })
    if (existing) {
      throw new ApiError('User with this email already exists', 409)
    }

    const salt = crypto.randomBytes(16).toString('hex')
    const derived = (await scryptAsync(password, salt, 64)) as Buffer
    const passwordHash = `${salt}:${derived.toString('hex')}`

    const user = await AdminUserModel.create({
      email: email.toLowerCase(),
      passwordHash,
      firstName: first_name || undefined,
      lastName: last_name || undefined,
      role: role || 'admin',
    })

    res.status(201).json(formatAdminUser(user))
  } catch (err) {
    next(err)
  }
})

router.patch(
  '/users/:id',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params
      const { email, password, first_name, last_name, role } = req.body as {
        email?: string
        password?: string
        first_name?: string
        last_name?: string
        role?: string
      }

      const problem = adminUserInputProblem({ email, password, role })
      if (problem) return res.status(400).json({ message: problem })

      const updates: Record<string, unknown> = {}
      if (email) updates.email = email.toLowerCase()
      if (first_name !== undefined) updates.firstName = first_name
      if (last_name !== undefined) updates.lastName = last_name
      if (role) updates.role = role
      if (password) {
        const salt = crypto.randomBytes(16).toString('hex')
        const derived = (await scryptAsync(password, salt, 64)) as Buffer
        updates.passwordHash = `${salt}:${derived.toString('hex')}`
      }

      const user = await AdminUserModel.findByIdAndUpdate(id, updates, {
        returnDocument: 'after',
        runValidators: true,
      })
        .select('email firstName lastName role createdAt updatedAt')
        .lean()

      if (!user) {
        throw new ApiError('User not found', 404)
      }

      res.json(formatAdminUser(user))
    } catch (err) {
      next(err)
    }
  },
)

router.delete(
  '/users/:id',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params
      if (req.user?.sub && String(req.user.sub) === String(id)) {
        return res.status(400).json({ message: "You can't delete your own account" })
      }
      if ((await AdminUserModel.countDocuments()) <= 1) {
        return res.status(400).json({ message: "Can't delete the last admin" })
      }
      const deleted = await AdminUserModel.findByIdAndDelete(id)
      if (!deleted) {
        throw new ApiError('User not found', 404)
      }
      res.json({ result: true })
    } catch (err) {
      next(err)
    }
  },
)

// Emails page: sends, opens and clicks for the automated emails.
router.get('/email-report', async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.json(await buildEmailReport(Number(req.query.days) || 7))
  } catch (err) {
    next(err)
  }
})

// Referral links page: active team members and whether SureSend knows them.
router.get('/referral-agents', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ agents: await listReferralAgents() })
  } catch (err) {
    next(err)
  }
})

// Hide photos: closed listings whose MLS photos the site must not show.
router.get('/hidden-photos', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    res.json({ listings: await getHiddenPhotoEntries() })
  } catch (err) {
    next(err)
  }
})

router.post('/hidden-photos', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const mls = normalizeMls(req.body?.mlsNumber)
    if (!mls) return res.status(400).json({ message: 'Enter an MLS number.' })
    const entries = await getHiddenPhotoEntries()
    if (entries.some((e) => e.mlsNumber === mls)) return res.json({ listings: entries })
    if (entries.length >= MAX_HIDDEN_PHOTOS) {
      return res.status(400).json({ message: `The list is full (${MAX_HIDDEN_PHOTOS}).` })
    }
    const found = (await listingsService.search({
      mlsNumber: [mls],
      status: [RplStatus.A, RplStatus.U],
      resultsPerPage: 1,
      listings: true,
    } as never)) as { listings?: Array<{ address?: Record<string, unknown>; status?: string }> }
    const listing = found.listings?.[0]
    if (!listing) return res.status(404).json({ message: `No listing found for MLS# ${mls}.` })
    const a = listing.address || {}
    const address = [
      [a['streetNumber'], a['streetName'], a['streetSuffix']].filter(Boolean).join(' '),
      a['unitNumber'] ? `#${a['unitNumber']}` : '',
      a['city'],
    ]
      .filter(Boolean)
      .join(', ')
    const listings = await saveHiddenPhotoEntries(
      [{ mlsNumber: mls, address, addedAt: new Date().toISOString() }, ...entries],
      req.user?.email,
    )
    res.json({ listings, active: listing.status === RplStatus.A })
  } catch (err) {
    next(err)
  }
})

router.delete('/hidden-photos/:mls', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const mls = normalizeMls(req.params['mls'])
    const entries = await getHiddenPhotoEntries()
    const listings = await saveHiddenPhotoEntries(
      entries.filter((e) => e.mlsNumber !== mls),
      req.user?.email,
    )
    res.json({ listings })
  } catch (err) {
    next(err)
  }
})

export default router
