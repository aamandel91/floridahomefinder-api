import { LeadsRepository } from '../repository/leads.js';
import type { Lead, CreateLeadInput, UpdateLeadInput, LeadActivity, CreateActivityInput, LeadFilters } from '../types/lead.js';
export declare class LeadsService {
    private leadsRepo;
    constructor(leadsRepo: LeadsRepository);
    /**
     * Create a new lead
     */
    createLead(orgId: string, input: CreateLeadInput): Promise<Lead>;
    /**
     * Update a lead
     */
    updateLead(orgId: string, id: string, input: UpdateLeadInput): Promise<Lead>;
    /**
     * Get lead by ID
     */
    getLeadById(orgId: string, id: string): Promise<Lead | null>;
    /**
     * Get leads with filtering
     */
    getLeads(orgId: string, filters?: LeadFilters): Promise<{
        leads: Lead[];
        total: number;
    }>;
    /**
     * Delete a lead
     */
    deleteLead(orgId: string, id: string): Promise<boolean>;
    /**
     * Add activity to lead
     */
    addActivity(orgId: string, leadId: string, input: CreateActivityInput, performedBy?: string): Promise<LeadActivity>;
    /**
     * Get activities for a lead
     */
    getActivities(orgId: string, leadId: string): Promise<LeadActivity[]>;
    /**
     * Get lead statistics
     */
    getStats(orgId: string): Promise<{
        total: number;
        byStatus: Record<string, number>;
        bySource: Record<string, number>;
    }>;
    /**
     * Bulk update leads
     */
    bulkUpdate(orgId: string, leadIds: string[], updates: UpdateLeadInput): Promise<Lead[]>;
}
//# sourceMappingURL=leads.d.ts.map