import { ApiError } from '../lib/errors.js';
export class OrganizationService {
    orgRepo;
    constructor(orgRepo) {
        this.orgRepo = orgRepo;
    }
    /**
     * Get organization by ID
     */
    async getOrganization(id) {
        return this.orgRepo.findById(id);
    }
    /**
     * Get organization by slug
     */
    async getOrganizationBySlug(slug) {
        return this.orgRepo.findBySlug(slug);
    }
    /**
     * Get organization by primary domain
     */
    async getOrganizationByPrimaryDomain(domain) {
        return this.orgRepo.findByPrimaryDomain(domain);
    }
    /**
     * Get organization by custom domain
     */
    async getOrganizationByCustomDomain(domain) {
        return this.orgRepo.findByCustomDomain(domain);
    }
    /**
     * Resolve organization from hostname (primary domain or custom domain)
     */
    async resolveOrganizationByHostname(hostname) {
        // Try custom domain first
        let org = await this.orgRepo.findByCustomDomain(hostname);
        if (org)
            return org;
        // Try primary domain (extract subdomain if present)
        const parts = hostname.split('.');
        if (parts.length >= 2) {
            // Try full hostname
            org = await this.orgRepo.findByPrimaryDomain(hostname);
            if (org)
                return org;
            // Try base domain (remove first subdomain)
            const baseDomain = parts.slice(1).join('.');
            org = await this.orgRepo.findByPrimaryDomain(baseDomain);
            if (org)
                return org;
        }
        return null;
    }
    /**
     * Update organization
     */
    async updateOrganization(id, input) {
        const org = await this.orgRepo.findById(id);
        if (!org) {
            throw new ApiError('Organization not found', { status: 404 });
        }
        // If updating slug, check for conflicts
        if (input.name && input.name !== org.name) {
            const newSlug = this.generateSlug(input.name);
            const existing = await this.orgRepo.findBySlug(newSlug);
            if (existing && existing.id !== id) {
                throw new ApiError('Organization slug already exists', { status: 409 });
            }
        }
        return this.orgRepo.updateOrganization(id, input);
    }
    /**
     * Get organization members
     */
    async getMembers(orgId) {
        return this.orgRepo.getMembers(orgId);
    }
    /**
     * Add member to organization
     */
    async addMember(orgId, email, role, invitedBy) {
        const org = await this.orgRepo.findById(orgId);
        if (!org) {
            throw new ApiError('Organization not found', { status: 404 });
        }
        return this.orgRepo.addMember(orgId, email, role, invitedBy);
    }
    /**
     * Update member role
     */
    async updateMemberRole(orgId, email, role) {
        return this.orgRepo.updateMemberRole(orgId, email, role);
    }
    /**
     * Remove member from organization
     */
    async removeMember(orgId, email) {
        // Prevent removing the last owner
        const members = await this.orgRepo.getMembers(orgId);
        const owners = members.filter((m) => m.role === 'owner');
        if (owners.length === 1 && owners[0]?.email === email) {
            throw new ApiError('Cannot remove the last owner', { status: 400 });
        }
        return this.orgRepo.removeMember(orgId, email);
    }
    /**
     * Create invitation
     */
    async createInvitation(orgId, email, role, invitedBy) {
        return this.orgRepo.createInvitation(orgId, email, role, invitedBy);
    }
    /**
     * Get invitation by token
     */
    async getInvitationByToken(token) {
        return this.orgRepo.findInvitationByToken(token);
    }
    /**
     * Accept invitation
     */
    async acceptInvitation(token, userEmail) {
        const invitation = await this.orgRepo.findInvitationByToken(token);
        if (!invitation) {
            throw new ApiError('Invalid or expired invitation', { status: 404 });
        }
        if (invitation.email !== userEmail) {
            throw new ApiError('Invitation email does not match', { status: 403 });
        }
        // Accept invitation
        await this.orgRepo.acceptInvitation(token);
        // Add member
        const member = await this.orgRepo.addMember(invitation.org_id, invitation.email, invitation.role, invitation.invited_by);
        // Mark as joined
        await this.orgRepo.updateMemberRole(invitation.org_id, invitation.email, invitation.role);
        const organization = await this.orgRepo.findById(invitation.org_id);
        return {
            organization: organization,
            member
        };
    }
    /**
     * Get agents with subdomains
     */
    async getAgentSubdomains(orgId) {
        return this.orgRepo.getAgentSubdomains(orgId);
    }
    /**
     * Find agent by subdomain
     */
    async findAgentBySubdomain(orgId, subdomain) {
        return this.orgRepo.findAgentBySubdomain(orgId, subdomain);
    }
    /**
     * Generate URL-safe slug from name
     */
    generateSlug(name) {
        return name
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-+|-+$/g, '');
    }
}
//# sourceMappingURL=organization.js.map