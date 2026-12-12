import type { Lead, CreateLeadInput, UpdateLeadInput, LeadActivity, CreateActivityInput, LeadFilters } from '../types/lead.js';
export declare class LeadsRepository {
    createLead(orgId: string, input: CreateLeadInput): Promise<Lead>;
    updateLead(orgId: string, id: string, input: UpdateLeadInput): Promise<Lead>;
    getLeadById(orgId: string, id: string): Promise<Lead | null>;
    getLeads(orgId: string, filters?: LeadFilters): Promise<{
        leads: Lead[];
        total: number;
    }>;
    deleteLead(orgId: string, id: string): Promise<boolean>;
    addActivity(orgId: string, leadId: string, input: CreateActivityInput): Promise<LeadActivity>;
    getActivities(orgId: string, leadId: string): Promise<LeadActivity[]>;
    getStats(orgId: string): Promise<{
        total: number;
        byStatus: Record<string, number>;
        bySource: Record<string, number>;
    }>;
    private formatLead;
    private formatActivity;
}
//# sourceMappingURL=leads.d.ts.map