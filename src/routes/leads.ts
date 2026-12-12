import { Router, Request, Response, NextFunction } from 'express'
import { tenantContext } from '../middleware/tenantContext.js'
import { ApiError } from '../lib/errors.js'
import { LeadsService } from '../services/leads.js'
import { LeadsRepository } from '../repository/leads.js'
import type { LeadFilters } from '../types/lead.js'

const router = Router()

router.use(tenantContext)

function getService() {
  return new LeadsService(new LeadsRepository())
}

function requireOrgId(req: Request): string {
  const orgId = req.orgId
  if (!orgId) {
    throw new ApiError('Organization context required', { status: 400 })
  }
  return String(orgId)
}

function requireId(req: Request): string {
  const id = req.params.id
  if (!id) {
    throw new ApiError('Id is required', { status: 400 })
  }
  return id
}

function buildFilters(query: Request['query']): LeadFilters {
  const {
    status,
    source,
    assigned_to,
    search,
    tags,
    date_from,
    date_to,
    limit = 20,
    offset = 0,
  } = query

  const filters: LeadFilters = {
    limit: Number(limit),
    offset: Number(offset),
  }
  if (status) filters.status = status as string
  if (source) filters.source = source as string
  if (assigned_to) filters.assigned_to = assigned_to as string
  if (search) filters.search = search as string
  if (date_from) filters.date_from = date_from as string
  if (date_to) filters.date_to = date_to as string
  if (tags) {
    filters.tags = (typeof tags === 'string' ? [tags] : tags) as string[]
  }
  return filters
}

router.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = requireOrgId(req)
    const filters = buildFilters(req.query)
    const leadsService = getService()
    const result = await leadsService.getLeads(orgId, filters)
    res.json(result)
  } catch (err) {
    next(err)
  }
})

router.get('/export.csv', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = requireOrgId(req)
    const filters = buildFilters({ ...req.query, limit: '10000', offset: '0' })
    const leadsService = getService()
    const { leads } = await leadsService.getLeads(orgId, filters)

    const escape = (v: unknown): string => {
      const s = v == null ? '' : String(v)
      if (s.includes(',') || s.includes('"') || s.includes('\n')) {
        return `"${s.replace(/"/g, '""')}"`
      }
      return s
    }

    const headers = [
      'ID', 'First Name', 'Last Name', 'Email', 'Phone',
      'Source', 'Status', 'Property Interest', 'Tags',
      'Notes', 'Created At',
    ]

    const rows = leads.map((l) => [
      escape(l.id),
      escape(l.first_name),
      escape(l.last_name),
      escape(l.email),
      escape(l.phone),
      escape(l.source),
      escape(l.status),
      escape(l.property_interest),
      escape((l.tags ?? []).join('; ')),
      escape(l.notes),
      escape(l.created_at?.toISOString()),
    ])

    const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n')

    const filename = `leads-${new Date().toISOString().slice(0, 10)}.csv`
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`)
    res.send('\uFEFF' + csv) // BOM for Excel UTF-8
  } catch (err) {
    next(err)
  }
})

router.get(
  '/stats',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = requireOrgId(req)
      const leadsService = getService()
      const stats = await leadsService.getStats(orgId)
      res.json(stats)
    } catch (err) {
      next(err)
    }
  },
)

router.post(
  '/bulk/update',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = requireOrgId(req)

      const { lead_ids, updates } = req.body as {
        lead_ids?: (string | number)[]
        updates?: Record<string, unknown>
      }

      if (!lead_ids || !Array.isArray(lead_ids)) {
        throw new ApiError('lead_ids array is required', { status: 400 })
      }

      if (!updates) {
        throw new ApiError('updates object is required', { status: 400 })
      }

      const leadsService = getService()
      const results = await leadsService.bulkUpdate(
        orgId,
        lead_ids.map((id) => String(id)),
        updates,
      )

      res.json({ updated: results.length, results })
    } catch (err) {
      next(err)
    }
  },
)

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = requireOrgId(req)
    const id = requireId(req)

    const leadsService = getService()
    const lead = await leadsService.getLeadById(orgId, id)

    if (!lead) {
      throw new ApiError('Lead not found', { status: 404 })
    }

    res.json(lead)
  } catch (err) {
    next(err)
  }
})

router.post('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = requireOrgId(req)
    const leadsService = getService()
    const lead = await leadsService.createLead(orgId, req.body)
    res.json(lead)
  } catch (err) {
    next(err)
  }
})

router.patch(
  '/:id',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = requireOrgId(req)
      const id = requireId(req)

      const leadsService = getService()
      const lead = await leadsService.updateLead(orgId, id, req.body)
      res.json(lead)
    } catch (err) {
      next(err)
    }
  },
)

router.delete(
  '/:id',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = requireOrgId(req)
      const id = requireId(req)

      const leadsService = getService()
      const success = await leadsService.deleteLead(orgId, id)
      res.json({ success })
    } catch (err) {
      next(err)
    }
  },
)

router.get(
  '/:id/activities',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = requireOrgId(req)
      const id = requireId(req)

      const leadsService = getService()
      const activities = await leadsService.getActivities(orgId, id)
      res.json(activities)
    } catch (err) {
      next(err)
    }
  },
)

router.post(
  '/:id/activities',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const orgId = requireOrgId(req)
      const id = requireId(req)
      const performedBy = req.user?.email

      const { activity_type, description, metadata } = req.body as {
        activity_type?: string
        description?: string
        metadata?: unknown
      }

      if (!activity_type) {
        throw new ApiError('activity_type is required', { status: 400 })
      }

      const activityInput: {
        activity_type: string
        description?: string
        metadata?: unknown
      } = { activity_type }
      if (description !== undefined) activityInput.description = description
      if (metadata !== undefined) activityInput.metadata = metadata

      const leadsService = getService()
      const activity = await leadsService.addActivity(
        orgId,
        id,
        activityInput,
        performedBy,
      )

      res.json(activity)
    } catch (err) {
      next(err)
    }
  },
)

export default router
