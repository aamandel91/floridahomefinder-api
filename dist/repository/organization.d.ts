import type { Organization, UpdateOrganizationInput, OrganizationMember, Invitation, AgentSubdomain } from '../types/organization.js';
export declare class OrganizationRepository {
    findById(id: bigint): Promise<Organization | null>;
    findBySlug(slug: string): Promise<Organization | null>;
    findByPrimaryDomain(domain: string): Promise<Organization | null>;
    findByCustomDomain(domain: string): Promise<Organization | null>;
    updateOrganization(id: bigint, input: UpdateOrganizationInput): Promise<Organization>;
    getMembers(orgId: bigint): Promise<OrganizationMember[]>;
    addMember(orgId: bigint, email: string, role: string, invitedBy: string): Promise<OrganizationMember>;
    updateMemberRole(orgId: bigint, email: string, role: string): Promise<OrganizationMember>;
    removeMember(orgId: bigint, email: string): Promise<boolean>;
    createInvitation(orgId: bigint, email: string, role: string, invitedBy: string): Promise<Invitation>;
    findInvitationByToken(token: string): Promise<Invitation | null>;
    acceptInvitation(token: string): Promise<Invitation>;
    getAgentSubdomains(orgId: bigint): Promise<AgentSubdomain[]>;
    findAgentBySubdomain(orgId: bigint, subdomain: string): Promise<AgentSubdomain | null>;
    private formatOrganization;
    private formatMember;
    private formatInvitation;
    private formatAgent;
}
//# sourceMappingURL=organization.d.ts.map