import { ApiError } from '../lib/errors.js';
export class LeadsService {
    leadsRepo;
    constructor(leadsRepo) {
        this.leadsRepo = leadsRepo;
    }
    /**
     * Create a new lead
     */
    async createLead(orgId, input) {
        // Validate email
        if (!input.email) {
            throw new ApiError('Email is required', { status: 400 });
        }
        const lead = await this.leadsRepo.createLead(orgId, input);
        // Create activity
        await this.leadsRepo.addActivity(orgId, lead.id, {
            activity_type: 'lead_created',
            description: 'Lead was created',
            metadata: { source: input.source || 'unknown' }
        });
        return lead;
    }
    /**
     * Update a lead
     */
    async updateLead(orgId, id, input) {
        const existing = await this.leadsRepo.getLeadById(orgId, id);
        if (!existing) {
            throw new ApiError('Lead not found', { status: 404 });
        }
        const lead = await this.leadsRepo.updateLead(orgId, id, input);
        // Track status change
        if (input.status && input.status !== existing.status) {
            await this.leadsRepo.addActivity(orgId, id, {
                activity_type: 'status_change',
                description: `Status changed from ${existing.status} to ${input.status}`,
                metadata: {
                    old_status: existing.status,
                    new_status: input.status
                }
            });
        }
        // Track assignment change
        if (input.assigned_to && input.assigned_to !== existing.assigned_to) {
            await this.leadsRepo.addActivity(orgId, id, {
                activity_type: 'assigned',
                description: `Assigned to ${input.assigned_to}`,
                metadata: {
                    old_assignee: existing.assigned_to,
                    new_assignee: input.assigned_to
                }
            });
        }
        return lead;
    }
    /**
     * Get lead by ID
     */
    async getLeadById(orgId, id) {
        return this.leadsRepo.getLeadById(orgId, id);
    }
    /**
     * Get leads with filtering
     */
    async getLeads(orgId, filters = {}) {
        return this.leadsRepo.getLeads(orgId, filters);
    }
    /**
     * Delete a lead
     */
    async deleteLead(orgId, id) {
        const existing = await this.leadsRepo.getLeadById(orgId, id);
        if (!existing) {
            throw new ApiError('Lead not found', { status: 404 });
        }
        return this.leadsRepo.deleteLead(orgId, id);
    }
    /**
     * Add activity to lead
     */
    async addActivity(orgId, leadId, input, performedBy) {
        const lead = await this.leadsRepo.getLeadById(orgId, leadId);
        if (!lead) {
            throw new ApiError('Lead not found', { status: 404 });
        }
        const activityInput = { ...input };
        if (performedBy !== undefined)
            activityInput.performed_by = performedBy;
        return this.leadsRepo.addActivity(orgId, leadId, activityInput);
    }
    /**
     * Get activities for a lead
     */
    async getActivities(orgId, leadId) {
        return this.leadsRepo.getActivities(orgId, leadId);
    }
    /**
     * Get lead statistics
     */
    async getStats(orgId) {
        return this.leadsRepo.getStats(orgId);
    }
    /**
     * Bulk update leads
     */
    async bulkUpdate(orgId, leadIds, updates) {
        const results = [];
        for (const leadId of leadIds) {
            try {
                const updated = await this.updateLead(orgId, leadId, updates);
                results.push(updated);
            }
            catch (error) {
                console.error(`Failed to update lead ${leadId}:`, error);
            }
        }
        return results;
    }
}
//# sourceMappingURL=leads.js.map