import { Router, Request, Response, NextFunction } from 'express'
import { ApiError } from '../lib/errors.js'
import { OrganizationService } from '../services/organization.js'
import { OrganizationRepository } from '../repository/organization.js'
import { requireAdminApi, requireAuth } from '../middleware/auth.js'

const router = Router()


function getService() {
  return new OrganizationService(new OrganizationRepository())
}

router.get('/resolve', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const hostname = req.hostname
    const orgService = getService()
    const organization =
      await orgService.resolveOrganizationByHostname(hostname)

    if (!organization) {
      throw new ApiError('Organization not found', { status: 404 })
    }

    res.json(organization)
  } catch (err) {
    next(err)
  }
})


router.get('/current', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const orgId = req.orgId

    if (!orgId) {
      throw new ApiError('Organization context not found', { status: 400 })
    }

    const orgService = getService()
    const organization = await orgService.getOrganization(BigInt(orgId))

    if (!organization) {
      throw new ApiError('Organization not found', { status: 404 })
    }

    res.json(organization)
  } catch (err) {
    next(err)
  }
})

router.post(
  '/invitations/:token/accept',
  requireAuth,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const token = req.params.token
      const userEmail = req.user?.email

      if (!token) {
        throw new ApiError('Token is required', { status: 400 })
      }
      if (!userEmail) {
        throw new ApiError('User email not found', { status: 401 })
      }

      const orgService = getService()
      const result = await orgService.acceptInvitation(token, userEmail)
      res.json(result)
    } catch (err) {
      next(err)
    }
  },
)

router.get('/:id', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const idParam = req.params.id
    if (!idParam) {
      throw new ApiError('Organization id is required', { status: 400 })
    }

    const orgService = getService()
    const organization = await orgService.getOrganization(BigInt(idParam))

    if (!organization) {
      throw new ApiError('Organization not found', { status: 404 })
    }

    res.json(organization)
  } catch (err) {
    next(err)
  }
})

router.patch(
  '/:id',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idParam = req.params.id
      if (!idParam) {
        throw new ApiError('Organization id is required', { status: 400 })
      }

      const orgId = BigInt(idParam)
      const orgService = getService()

      const body = req.body as {
        name?: string
        plan?: string
        status?: string
        settings?: Record<string, unknown>
        primary_domain?: string
        custom_domain?: string
        logo_cloudinary_id?: string
        primary_color?: string
        secondary_color?: string
        contact_email?: string
        contact_phone?: string
      }

      const {
        name,
        plan,
        status,
        settings,
        primary_domain,
        custom_domain,
        logo_cloudinary_id,
        primary_color,
        secondary_color,
        contact_email,
        contact_phone,
      } = body

      const updateInput: Record<string, unknown> = {}
      if (name !== undefined) updateInput.name = name
      if (plan !== undefined) updateInput.plan = plan
      if (status !== undefined) updateInput.status = status
      if (settings !== undefined) updateInput.settings = settings
      if (primary_domain !== undefined)
        updateInput.primary_domain = primary_domain
      if (custom_domain !== undefined)
        updateInput.custom_domain = custom_domain
      if (logo_cloudinary_id !== undefined)
        updateInput.logo_cloudinary_id = logo_cloudinary_id
      if (primary_color !== undefined) updateInput.primary_color = primary_color
      if (secondary_color !== undefined)
        updateInput.secondary_color = secondary_color
      if (contact_email !== undefined)
        updateInput.contact_email = contact_email
      if (contact_phone !== undefined)
        updateInput.contact_phone = contact_phone

      const organization = await orgService.updateOrganization(
        orgId,
        updateInput as any,
      )

      res.json(organization)
    } catch (err) {
      next(err)
    }
  },
)

router.get(
  '/:id/members',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idParam = req.params.id
      if (!idParam) {
        throw new ApiError('Organization id is required', { status: 400 })
      }

      const orgService = getService()
      const members = await orgService.getMembers(BigInt(idParam))
      res.json(members)
    } catch (err) {
      next(err)
    }
  },
)

router.post(
  '/:id/members',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idParam = req.params.id
      if (!idParam) {
        throw new ApiError('Organization id is required', { status: 400 })
      }

      const { email, role } = req.body as { email?: string; role?: string }

      if (!email || !role) {
        throw new ApiError('email and role are required', { status: 400 })
      }

      const invitedBy = req.user?.email
      const orgService = getService()
      const member = await orgService.addMember(
        BigInt(idParam),
        email,
        role,
        invitedBy,
      )
      res.json(member)
    } catch (err) {
      next(err)
    }
  },
)

router.patch(
  '/:id/members/:email',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idParam = req.params.id
      const email = req.params.email
      if (!idParam || !email) {
        throw new ApiError('Organization id and email are required', {
          status: 400,
        })
      }

      const { role } = req.body as { role?: string }

      if (!role) {
        throw new ApiError('role is required', { status: 400 })
      }

      const orgService = getService()
      const member = await orgService.updateMemberRole(
        BigInt(idParam),
        email,
        role,
      )
      res.json(member)
    } catch (err) {
      next(err)
    }
  },
)

router.delete(
  '/:id/members/:email',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idParam = req.params.id
      const email = req.params.email
      if (!idParam || !email) {
        throw new ApiError('Organization id and email are required', {
          status: 400,
        })
      }

      const orgService = getService()
      const success = await orgService.removeMember(BigInt(idParam), email)
      res.json({ success })
    } catch (err) {
      next(err)
    }
  },
)

router.post(
  '/:id/invitations',
  requireAdminApi,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idParam = req.params.id
      if (!idParam) {
        throw new ApiError('Organization id is required', { status: 400 })
      }

      const { email, role } = req.body as { email?: string; role?: string }

      if (!email || !role) {
        throw new ApiError('email and role are required', { status: 400 })
      }

      const invitedBy = req.user?.email
      const orgService = getService()
      const invitation = await orgService.createInvitation(
        BigInt(idParam),
        email,
        role,
        invitedBy,
      )
      res.json(invitation)
    } catch (err) {
      next(err)
    }
  },
)

router.get(
  '/:id/agents/subdomains',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idParam = req.params.id
      if (!idParam) {
        throw new ApiError('Organization id is required', { status: 400 })
      }

      const orgService = getService()
      const agents = await orgService.getAgentSubdomains(BigInt(idParam))
      res.json(agents)
    } catch (err) {
      next(err)
    }
  },
)

router.get(
  '/:id/agents/subdomain/:subdomain',
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const idParam = req.params.id
      const subdomain = req.params.subdomain
      if (!idParam || !subdomain) {
        throw new ApiError('Organization id and subdomain are required', {
          status: 400,
        })
      }

      const orgService = getService()
      const agent = await orgService.findAgentBySubdomain(
        BigInt(idParam),
        subdomain,
      )

      if (!agent) {
        throw new ApiError('Agent not found', { status: 404 })
      }

      res.json(agent)
    } catch (err) {
      next(err)
    }
  },
)

export default router
