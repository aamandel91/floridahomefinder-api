import type { Logger } from 'pino'
import RepliersClients from './repliers/clients.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { tenant as backendTenant } from '../config/tenant.config.js'
import mongoose from 'mongoose'

export interface SiteUserRecord {
  id: string
  email: string
  name?: string | null
  phone?: string | null
  repliers_client_id?: number | null
}

export interface ProvisionResult {
  repliersClientId: number | null
  agentId: number
  skipped?: 'no-agent-id' | 'already-provisioned'
}

export default class RepliersClientsService {
  constructor(
    private logger: Logger,
    private repliersClients: RepliersClients,
  ) {}

  async provisionForUser(user: SiteUserRecord): Promise<ProvisionResult> {
    const agentId = backendTenant.repliers.agentId
    if (!agentId) {
      this.logger.warn(
        { data: { userId: user.id } },
        '[RepliersClientsService.provisionForUser]: REPLIERS_AGENT_ID is unset; skipping Repliers client provisioning.',
      )
      return { repliersClientId: null, agentId: 0, skipped: 'no-agent-id' }
    }

    if (user.repliers_client_id) {
      return {
        repliersClientId: user.repliers_client_id,
        agentId,
        skipped: 'already-provisioned',
      }
    }

    const { fname, lname } = splitName(user.name)

    try {
      const created = await this.repliersClients.create({
        agentId,
        email: user.email,
        ...(fname ? { fname } : {}),
        ...(lname ? { lname } : {}),
        ...(user.phone ? { phone: user.phone } : {}),
        preferences: { email: true, sms: !!user.phone, unsubscribe: false },
        status: true,
      })

      await SiteUserModel.updateOne(
        { _id: user.id },
        { $set: { repliersClientId: created.clientId } },
      )

      return { repliersClientId: created.clientId, agentId }
    } catch (err) {
      this.logger.error(
        { err, data: { userId: user.id, agentId } },
        '[RepliersClientsService.provisionForUser]: Repliers client provisioning failed',
      )
      return { repliersClientId: null, agentId }
    }
  }

  async reassignAgent(
    userId: string,
    newAgentId: number,
    _reason: string = 'manual',
  ): Promise<void> {
    const user = await SiteUserModel.findById(userId).lean()
    if (user?.repliersClientId) {
      try {
        await this.repliersClients.update({
          clientId: user.repliersClientId,
          agentId: newAgentId,
        })
      } catch (err) {
        this.logger.error(
          { err, data: { userId, newAgentId } },
          '[RepliersClientsService.reassignAgent]: Failed to update Repliers client agentId',
        )
      }
    }
  }

  async getCurrentAssignedAgent(
    _userId: string,
  ): Promise<{ agentId: number; assignedAt: Date } | null> {
    const agentId = backendTenant.repliers.agentId
    if (!agentId) return null
    return { agentId, assignedAt: new Date() }
  }

  async backfillMissing(
    limit: number = 50,
  ): Promise<{ attempted: number; provisioned: number }> {
    const users = await SiteUserModel.find({
      $or: [{ repliersClientId: { $exists: false } }, { repliersClientId: null }],
    })
      .limit(limit)
      .select('_id email name phone repliersClientId')
      .lean()

    let provisioned = 0
    for (const u of users) {
      const r = await this.provisionForUser({
        id: String(u._id),
        email: u.email,
        name: u.name,
        phone: u.phone,
        repliers_client_id: u.repliersClientId,
      })
      if (r.repliersClientId) provisioned++
    }
    return { attempted: users.length, provisioned }
  }
}

function splitName(name?: string | null): { fname?: string; lname?: string } {
  if (!name) return {}
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return {}
  if (parts.length === 1) {
    const f = parts[0]
    return f ? { fname: f } : {}
  }
  const f = parts[0]
  const l = parts.slice(1).join(' ')
  if (!f) return l ? { lname: l } : {}
  return { fname: f, lname: l }
}

export function toSiteUserRecord(doc: {
  _id: mongoose.Types.ObjectId
  email: string
  name?: string
  phone?: string
  repliersClientId?: number
}): SiteUserRecord {
  return {
    id: String(doc._id),
    email: doc.email,
    name: doc.name,
    phone: doc.phone,
    repliers_client_id: doc.repliersClientId,
  }
}
