import crypto from 'crypto';
import { OrganizationModel } from '../models/Organization.js';
import { OrganizationMemberModel } from '../models/OrganizationMember.js';
import { InvitationModel } from '../models/Invitation.js';
import { AgentModel } from '../models/Agent.js';
function toObjectId(id) {
    return String(id);
}
export class OrganizationRepository {
    async findById(id) {
        const org = await OrganizationModel.findById(toObjectId(id)).lean();
        return org ? this.formatOrganization(org) : null;
    }
    async findBySlug(slug) {
        const org = await OrganizationModel.findOne({ slug }).lean();
        return org ? this.formatOrganization(org) : null;
    }
    async findByPrimaryDomain(domain) {
        const org = await OrganizationModel.findOne({ primaryDomain: domain }).lean();
        return org ? this.formatOrganization(org) : null;
    }
    async findByCustomDomain(domain) {
        const org = await OrganizationModel.findOne({ customDomain: domain }).lean();
        return org ? this.formatOrganization(org) : null;
    }
    async updateOrganization(id, input) {
        const updateData = {};
        if (input.name)
            updateData.name = input.name;
        if (input.plan)
            updateData.plan = input.plan;
        if (input.status)
            updateData.status = input.status;
        if (input.settings)
            updateData.settings = input.settings;
        if (input.primary_domain)
            updateData.primaryDomain = input.primary_domain;
        if (input.custom_domain !== undefined)
            updateData.customDomain = input.custom_domain;
        if (input.logo_cloudinary_id !== undefined)
            updateData.logoCloudinaryId = input.logo_cloudinary_id;
        if (input.primary_color)
            updateData.primaryColor = input.primary_color;
        if (input.secondary_color)
            updateData.secondaryColor = input.secondary_color;
        if (input.contact_email !== undefined)
            updateData.contactEmail = input.contact_email;
        if (input.contact_phone !== undefined)
            updateData.contactPhone = input.contact_phone;
        const org = await OrganizationModel.findByIdAndUpdate(toObjectId(id), updateData, { new: true }).lean();
        return this.formatOrganization(org);
    }
    async getMembers(orgId) {
        const members = await OrganizationMemberModel.find({ orgId: toObjectId(orgId) })
            .sort({ createdAt: -1 })
            .lean();
        return members.map((m) => this.formatMember(m));
    }
    async addMember(orgId, email, role, invitedBy) {
        const now = new Date();
        const member = await OrganizationMemberModel.create({
            orgId: toObjectId(orgId),
            email,
            role,
            invitedBy,
            invitedAt: now,
        });
        return this.formatMember(member.toObject());
    }
    async updateMemberRole(orgId, email, role) {
        const member = await OrganizationMemberModel.findOneAndUpdate({ orgId: toObjectId(orgId), email }, { role }, { new: true }).lean();
        return this.formatMember(member);
    }
    async removeMember(orgId, email) {
        const result = await OrganizationMemberModel.deleteOne({
            orgId: toObjectId(orgId),
            email,
        });
        return result.deletedCount > 0;
    }
    async createInvitation(orgId, email, role, invitedBy) {
        const expiresAt = new Date();
        expiresAt.setDate(expiresAt.getDate() + 7);
        const token = crypto.randomBytes(32).toString('hex');
        const invitation = await InvitationModel.create({
            orgId: toObjectId(orgId),
            email,
            role,
            token,
            invitedBy,
            expiresAt,
        });
        return this.formatInvitation(invitation.toObject());
    }
    async findInvitationByToken(token) {
        const invitation = await InvitationModel.findOne({
            token,
            acceptedAt: null,
            expiresAt: { $gt: new Date() },
        }).lean();
        return invitation ? this.formatInvitation(invitation) : null;
    }
    async acceptInvitation(token) {
        const invitation = await InvitationModel.findOneAndUpdate({ token }, { acceptedAt: new Date() }, { new: true }).lean();
        return this.formatInvitation(invitation);
    }
    async getAgentSubdomains(orgId) {
        const agents = await AgentModel.find({
            orgId: toObjectId(orgId),
            subdomain: { $ne: null },
        })
            .select('orgId email firstName lastName fullName subdomain active')
            .lean();
        return agents.map((a) => this.formatAgent(a));
    }
    async findAgentBySubdomain(orgId, subdomain) {
        const agent = await AgentModel.findOne({
            orgId: toObjectId(orgId),
            subdomain,
        })
            .select('orgId email firstName lastName fullName subdomain active')
            .lean();
        return agent ? this.formatAgent(agent) : null;
    }
    formatOrganization(doc) {
        const id = doc._id ?? doc.id;
        return {
            id: BigInt(String(id)),
            name: doc.name,
            slug: doc.slug,
            plan: doc.plan,
            status: doc.status,
            settings: doc.settings ?? {},
            primary_domain: doc.primaryDomain ?? '',
            custom_domain: doc.customDomain ?? null,
            logo_cloudinary_id: doc.logoCloudinaryId ?? null,
            primary_color: doc.primaryColor,
            secondary_color: doc.secondaryColor,
            contact_email: doc.contactEmail ?? null,
            contact_phone: doc.contactPhone ?? null,
            created_at: new Date(doc.createdAt),
            updated_at: new Date(doc.updatedAt),
        };
    }
    formatMember(doc) {
        const id = doc._id ?? doc.id;
        return {
            id: BigInt(String(id)),
            org_id: BigInt(String(doc.orgId)),
            email: doc.email,
            role: doc.role,
            invited_by: doc.invitedBy ?? null,
            invited_at: doc.invitedAt ? new Date(doc.invitedAt) : null,
            joined_at: doc.joinedAt ? new Date(doc.joinedAt) : null,
            created_at: new Date(doc.createdAt),
        };
    }
    formatInvitation(doc) {
        const id = doc._id ?? doc.id;
        return {
            id: BigInt(String(id)),
            org_id: BigInt(String(doc.orgId)),
            email: doc.email,
            role: doc.role,
            token: doc.token,
            invited_by: doc.invitedBy ?? null,
            expires_at: doc.expiresAt ? new Date(doc.expiresAt) : null,
            accepted_at: doc.acceptedAt ? new Date(doc.acceptedAt) : null,
            created_at: new Date(doc.createdAt),
        };
    }
    formatAgent(doc) {
        const id = doc._id ?? doc.id;
        return {
            id: BigInt(String(id)),
            org_id: BigInt(String(doc.orgId)),
            email: doc.email,
            first_name: doc.firstName ?? null,
            last_name: doc.lastName ?? null,
            full_name: doc.fullName ?? null,
            subdomain: doc.subdomain ?? null,
            active: doc.active,
        };
    }
}
//# sourceMappingURL=organization.js.map