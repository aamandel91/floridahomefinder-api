import crypto from 'crypto'
import { OrganizationModel } from '../models/Organization.js'
import { OrganizationMemberModel } from '../models/OrganizationMember.js'
import { InvitationModel } from '../models/Invitation.js'
import { AgentModel } from '../models/Agent.js'
import type {
  Organization,
  UpdateOrganizationInput,
  OrganizationMember,
  Invitation,
  AgentSubdomain,
} from '../types/organization.js'

function toObjectId(id: bigint | string): string {
  return String(id)
}

export class OrganizationRepository {
  async findById(id: bigint): Promise<Organization | null> {
    const org = await OrganizationModel.findById(toObjectId(id)).lean()
    return org ? this.formatOrganization(org) : null
  }

  async findBySlug(slug: string): Promise<Organization | null> {
    const org = await OrganizationModel.findOne({ slug }).lean()
    return org ? this.formatOrganization(org) : null
  }

  async findByPrimaryDomain(domain: string): Promise<Organization | null> {
    const org = await OrganizationModel.findOne({ primaryDomain: domain }).lean()
    return org ? this.formatOrganization(org) : null
  }

  async findByCustomDomain(domain: string): Promise<Organization | null> {
    const org = await OrganizationModel.findOne({ customDomain: domain }).lean()
    return org ? this.formatOrganization(org) : null
  }

  async updateOrganization(
    id: bigint,
    input: UpdateOrganizationInput,
  ): Promise<Organization> {
    const updateData: Record<string, unknown> = {}

    if (input.name) updateData.name = input.name
    if (input.plan) updateData.plan = input.plan
    if (input.status) updateData.status = input.status
    if (input.settings) updateData.settings = input.settings
    if (input.primary_domain) updateData.primaryDomain = input.primary_domain
    if (input.custom_domain !== undefined)
      updateData.customDomain = input.custom_domain
    if (input.logo_cloudinary_id !== undefined)
      updateData.logoCloudinaryId = input.logo_cloudinary_id
    if (input.primary_color) updateData.primaryColor = input.primary_color
    if (input.secondary_color) updateData.secondaryColor = input.secondary_color
    if (input.contact_email !== undefined)
      updateData.contactEmail = input.contact_email
    if (input.contact_phone !== undefined)
      updateData.contactPhone = input.contact_phone

    const org = await OrganizationModel.findByIdAndUpdate(
      toObjectId(id),
      updateData,
      { returnDocument: 'after' },
    ).lean()

    return this.formatOrganization(org!)
  }

  async getMembers(orgId: bigint): Promise<OrganizationMember[]> {
    const members = await OrganizationMemberModel.find({ orgId: toObjectId(orgId) })
      .sort({ createdAt: -1 })
      .lean()
    return members.map((m) => this.formatMember(m))
  }

  async addMember(
    orgId: bigint,
    email: string,
    role: string,
    invitedBy: string,
  ): Promise<OrganizationMember> {
    const now = new Date()
    const member = await OrganizationMemberModel.create({
      orgId: toObjectId(orgId),
      email,
      role,
      invitedBy,
      invitedAt: now,
    })
    return this.formatMember(member.toObject() as unknown as Record<string, unknown>)
  }

  async updateMemberRole(
    orgId: bigint,
    email: string,
    role: string,
  ): Promise<OrganizationMember> {
    const member = await OrganizationMemberModel.findOneAndUpdate(
      { orgId: toObjectId(orgId), email },
      { role },
      { returnDocument: 'after' },
    ).lean()
    return this.formatMember(member!)
  }

  async removeMember(orgId: bigint, email: string): Promise<boolean> {
    const result = await OrganizationMemberModel.deleteOne({
      orgId: toObjectId(orgId),
      email,
    })
    return result.deletedCount > 0
  }

  async createInvitation(
    orgId: bigint,
    email: string,
    role: string,
    invitedBy: string,
  ): Promise<Invitation> {
    const expiresAt = new Date()
    expiresAt.setDate(expiresAt.getDate() + 7)
    const token = crypto.randomBytes(32).toString('hex')

    const invitation = await InvitationModel.create({
      orgId: toObjectId(orgId),
      email,
      role,
      token,
      invitedBy,
      expiresAt,
    })
    return this.formatInvitation(invitation.toObject() as unknown as Record<string, unknown>)
  }

  async findInvitationByToken(token: string): Promise<Invitation | null> {
    const invitation = await InvitationModel.findOne({
      token,
      acceptedAt: null,
      expiresAt: { $gt: new Date() },
    }).lean()
    return invitation ? this.formatInvitation(invitation) : null
  }

  async acceptInvitation(token: string): Promise<Invitation> {
    const invitation = await InvitationModel.findOneAndUpdate(
      { token },
      { acceptedAt: new Date() },
      { returnDocument: 'after' },
    ).lean()
    return this.formatInvitation(invitation!)
  }

  async getAgentSubdomains(orgId: bigint): Promise<AgentSubdomain[]> {
    const agents = await AgentModel.find({
      orgId: toObjectId(orgId),
      subdomain: { $ne: null },
    })
      .select('orgId email firstName lastName fullName subdomain active')
      .lean()
    return agents.map((a) => this.formatAgent(a))
  }

  async findAgentBySubdomain(
    orgId: bigint,
    subdomain: string,
  ): Promise<AgentSubdomain | null> {
    const agent = await AgentModel.findOne({
      orgId: toObjectId(orgId),
      subdomain,
    })
      .select('orgId email firstName lastName fullName subdomain active')
      .lean()
    return agent ? this.formatAgent(agent) : null
  }

  private formatOrganization(lean: object): Organization {
    const doc = lean as Record<string, unknown>
    const id = doc._id ?? doc.id
    return {
      id: BigInt(String(id)),
      name: doc.name as string,
      slug: doc.slug as string,
      plan: doc.plan as string,
      status: doc.status as string,
      settings: (doc.settings as Record<string, unknown>) ?? {},
      primary_domain: (doc.primaryDomain as string) ?? '',
      custom_domain: (doc.customDomain as string) ?? null,
      logo_cloudinary_id: (doc.logoCloudinaryId as string) ?? null,
      primary_color: doc.primaryColor as string,
      secondary_color: doc.secondaryColor as string,
      contact_email: (doc.contactEmail as string) ?? null,
      contact_phone: (doc.contactPhone as string) ?? null,
      created_at: new Date(doc.createdAt as Date),
      updated_at: new Date(doc.updatedAt as Date),
    }
  }

  private formatMember(lean: object): OrganizationMember {
    const doc = lean as Record<string, unknown>
    const id = doc._id ?? doc.id
    return {
      id: BigInt(String(id)),
      org_id: BigInt(String(doc.orgId)),
      email: doc.email as string,
      role: doc.role as string,
      invited_by: (doc.invitedBy as string) ?? null,
      invited_at: doc.invitedAt ? new Date(doc.invitedAt as Date) : null,
      joined_at: doc.joinedAt ? new Date(doc.joinedAt as Date) : null,
      created_at: new Date(doc.createdAt as Date),
    }
  }

  private formatInvitation(lean: object): Invitation {
    const doc = lean as Record<string, unknown>
    const id = doc._id ?? doc.id
    return {
      id: BigInt(String(id)),
      org_id: BigInt(String(doc.orgId)),
      email: doc.email as string,
      role: doc.role as string,
      token: doc.token as string,
      invited_by: (doc.invitedBy as string) ?? null,
      expires_at: doc.expiresAt ? new Date(doc.expiresAt as Date) : null,
      accepted_at: doc.acceptedAt ? new Date(doc.acceptedAt as Date) : null,
      created_at: new Date(doc.createdAt as Date),
    }
  }

  private formatAgent(lean: object): AgentSubdomain {
    const doc = lean as Record<string, unknown>
    const id = doc._id ?? doc.id
    return {
      id: BigInt(String(id)),
      org_id: BigInt(String(doc.orgId)),
      email: doc.email as string,
      first_name: (doc.firstName as string) ?? null,
      last_name: (doc.lastName as string) ?? null,
      full_name: (doc.fullName as string) ?? null,
      subdomain: (doc.subdomain as string) ?? null,
      active: doc.active as boolean,
    }
  }
}
