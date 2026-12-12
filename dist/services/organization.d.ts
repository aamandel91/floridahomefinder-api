import { OrganizationRepository } from '../repository/organization.js';
import type { Organization, UpdateOrganizationInput, OrganizationMember, Invitation, AgentSubdomain } from '../types/organization.js';
export declare class OrganizationService {
    private orgRepo;
    constructor(orgRepo: OrganizationRepository);
    /**
     * Get organization by ID
     */
    getOrganization(id: bigint): Promise<Organization | null>;
    /**
     * Get organization by slug
     */
    getOrganizationBySlug(slug: string): Promise<Organization | null>;
    /**
     * Get organization by primary domain
     */
    getOrganizationByPrimaryDomain(domain: string): Promise<Organization | null>;
    /**
     * Get organization by custom domain
     */
    getOrganizationByCustomDomain(domain: string): Promise<Organization | null>;
    /**
     * Resolve organization from hostname (primary domain or custom domain)
     */
    resolveOrganizationByHostname(hostname: string): Promise<Organization | null>;
    /**
     * Update organization
     */
    updateOrganization(id: bigint, input: UpdateOrganizationInput): Promise<Organization>;
    /**
     * Get organization members
     */
    getMembers(orgId: bigint): Promise<OrganizationMember[]>;
    /**
     * Add member to organization
     */
    addMember(orgId: bigint, email: string, role: string, invitedBy: string): Promise<OrganizationMember>;
    /**
     * Update member role
     */
    updateMemberRole(orgId: bigint, email: string, role: string): Promise<OrganizationMember>;
    /**
     * Remove member from organization
     */
    removeMember(orgId: bigint, email: string): Promise<boolean>;
    /**
     * Create invitation
     */
    createInvitation(orgId: bigint, email: string, role: string, invitedBy: string): Promise<Invitation>;
    /**
     * Get invitation by token
     */
    getInvitationByToken(token: string): Promise<Invitation | null>;
    /**
     * Accept invitation
     */
    acceptInvitation(token: string, userEmail: string): Promise<{
        organization: Organization;
        member: OrganizationMember;
    }>;
    /**
     * Get agents with subdomains
     */
    getAgentSubdomains(orgId: bigint): Promise<AgentSubdomain[]>;
    /**
     * Find agent by subdomain
     */
    findAgentBySubdomain(orgId: bigint, subdomain: string): Promise<AgentSubdomain | null>;
    /**
     * Generate URL-safe slug from name
     */
    private generateSlug;
}
//# sourceMappingURL=organization.d.ts.map