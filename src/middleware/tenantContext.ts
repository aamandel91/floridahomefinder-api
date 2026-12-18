import { Request, Response, NextFunction } from 'express'
import { OrganizationModel } from '../models/Organization.js'
import { tenant } from '../config/tenant.config.js'

/**
 * The 'default' org, else the first org; creates the 'default' org when the
 * database has none. Single-site installs never create one by hand, and without
 * it admin Leads answered "Organization context required" and home-estimate
 * leads were not saved.
 */
export async function findOrCreateDefaultOrgId(): Promise<string> {
  const existing = await OrganizationModel.findOne({ slug: 'default' }).select('_id').lean()
    ?? await OrganizationModel.findOne({}).sort({ _id: 1 }).select('_id').lean()
  if (existing) return existing._id.toString()
  const created = await OrganizationModel.findOneAndUpdate(
    { slug: 'default' },
    { $setOnInsert: { slug: 'default', name: tenant.brand.siteName } },
    { upsert: true, returnDocument: 'after' },
  ).select('_id').lean()
  return created!._id.toString()
}

export async function tenantContext(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    // Use orgId from JWT if present
    if (req.user?.orgId) {
      req.orgId = req.user.orgId
      next()
      return
    }

    // Try to resolve from hostname
    const hostname = req.hostname
    if (hostname && hostname !== 'localhost') {
      const org = await OrganizationModel.findOne({
        $or: [{ primaryDomain: hostname }, { customDomain: hostname }]
      }).select('_id').lean()
      if (org) {
        req.orgId = org._id.toString()
      }
    }

    // Fallback to default org, then first available org
    if (!req.orgId) {
      req.orgId = await findOrCreateDefaultOrgId()
    }

    next()
  } catch (err) {
    next(err)
  }
}
