import { LeadModel } from '../models/Lead.js'
import { LeadActivityModel } from '../models/LeadActivity.js'
import type {
  Lead,
  CreateLeadInput,
  UpdateLeadInput,
  LeadActivity,
  CreateActivityInput,
  LeadFilters,
} from '../types/lead.js'

function toObjectId(id: string): string {
  return String(id)
}

export class LeadsRepository {
  async createLead(orgId: string, input: CreateLeadInput): Promise<Lead> {
    const lead = await LeadModel.create({
      orgId: toObjectId(orgId),
      firstName: input.first_name || undefined,
      lastName: input.last_name || undefined,
      email: input.email,
      phone: input.phone || undefined,
      source: input.source || undefined,
      status: input.status || 'new',
      assignedTo: input.assigned_to || undefined,
      propertyInterest: input.property_interest || undefined,
      tags: input.tags || [],
      customFields: input.custom_fields || {},
      notes: input.notes || undefined,
    })
    return this.formatLead(lead.toObject() as unknown as Record<string, unknown>)
  }

  async updateLead(
    orgId: string,
    id: string,
    input: UpdateLeadInput,
  ): Promise<Lead> {
    const updateData: Record<string, unknown> = {}

    if (input.first_name !== undefined) updateData.firstName = input.first_name
    if (input.last_name !== undefined) updateData.lastName = input.last_name
    if (input.email !== undefined) updateData.email = input.email
    if (input.phone !== undefined) updateData.phone = input.phone
    if (input.source !== undefined) updateData.source = input.source
    if (input.status !== undefined) updateData.status = input.status
    if (input.assigned_to !== undefined) updateData.assignedTo = input.assigned_to
    if (input.property_interest !== undefined)
      updateData.propertyInterest = input.property_interest
    if (input.tags !== undefined) updateData.tags = input.tags
    if (input.custom_fields !== undefined) updateData.customFields = input.custom_fields
    if (input.notes !== undefined) updateData.notes = input.notes
    if (input.last_contact_at !== undefined)
      updateData.lastContactAt = input.last_contact_at

    const lead = await LeadModel.findOneAndUpdate(
      { _id: toObjectId(id), orgId: toObjectId(orgId) },
      updateData,
      { returnDocument: 'after' },
    ).lean()

    return this.formatLead(lead!)
  }

  async getLeadById(orgId: string, id: string): Promise<Lead | null> {
    const lead = await LeadModel.findOne({
      _id: toObjectId(id),
      orgId: toObjectId(orgId),
    }).lean()
    return lead ? this.formatLead(lead) : null
  }

  async getLeads(
    orgId: string,
    filters: LeadFilters = {},
  ): Promise<{ leads: Lead[]; total: number }> {
    const query: Record<string, unknown> = { orgId: toObjectId(orgId) }

    if (filters.status) {
      query.status = filters.status
    }

    if (filters.source) {
      query.source = filters.source
    }

    if (filters.assigned_to) {
      query.assignedTo = filters.assigned_to
    }

    if (filters.search) {
      const regex = new RegExp(filters.search, 'i')
      query.$or = [
        { firstName: regex },
        { lastName: regex },
        { email: regex },
        { phone: regex },
      ]
    }

    if (filters.tags && filters.tags.length > 0) {
      query.tags = { $all: filters.tags }
    }

    if (filters.date_from || filters.date_to) {
      const dateRange: Record<string, Date> = {}
      if (filters.date_from) dateRange.$gte = new Date(filters.date_from)
      if (filters.date_to) {
        const to = new Date(filters.date_to)
        to.setHours(23, 59, 59, 999)
        dateRange.$lte = to
      }
      query.createdAt = dateRange
    }

    const limit = filters.limit || 20
    const offset = filters.offset || 0

    const [leads, total] = await Promise.all([
      LeadModel.find(query)
        .sort({ createdAt: -1 })
        .skip(offset)
        .limit(limit)
        .lean(),
      LeadModel.countDocuments(query),
    ])

    return {
      leads: leads.map((lead) => this.formatLead(lead)),
      total,
    }
  }

  async deleteLead(orgId: string, id: string): Promise<boolean> {
    const result = await LeadModel.deleteOne({
      _id: toObjectId(id),
      orgId: toObjectId(orgId),
    })
    return result.deletedCount > 0
  }

  async addActivity(
    orgId: string,
    leadId: string,
    input: CreateActivityInput,
  ): Promise<LeadActivity> {
    const activity = await LeadActivityModel.create({
      orgId: toObjectId(orgId),
      leadId: toObjectId(leadId),
      activityType: input.activity_type,
      description: input.description || undefined,
      performedBy: input.performed_by || undefined,
      metadata: input.metadata || {},
    })
    return this.formatActivity(activity.toObject() as unknown as Record<string, unknown>)
  }

  async getActivities(orgId: string, leadId: string): Promise<LeadActivity[]> {
    const activities = await LeadActivityModel.find({
      orgId: toObjectId(orgId),
      leadId: toObjectId(leadId),
    })
      .sort({ createdAt: -1 })
      .lean()
    return activities.map((activity) => this.formatActivity(activity))
  }

  async getStats(orgId: string): Promise<{
    total: number
    byStatus: Record<string, number>
    bySource: Record<string, number>
  }> {
    const orgFilter = { orgId: toObjectId(orgId) }

    const [total, byStatusRows, bySourceRows] = await Promise.all([
      LeadModel.countDocuments(orgFilter),
      LeadModel.aggregate([
        { $match: orgFilter },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
      LeadModel.aggregate([
        { $match: orgFilter },
        { $group: { _id: '$source', count: { $sum: 1 } } },
      ]),
    ])

    return {
      total,
      byStatus: byStatusRows.reduce<Record<string, number>>((acc, row) => {
        const key = row._id ?? 'unknown'
        acc[key] = row.count
        return acc
      }, {}),
      bySource: bySourceRows.reduce<Record<string, number>>((acc, row) => {
        acc[row._id || 'unknown'] = row.count
        return acc
      }, {}),
    }
  }

  private formatLead(lean: object): Lead {
    const lead = lean as Record<string, unknown>
    const id = lead._id ?? lead.id
    return {
      id: String(id),
      org_id: String(lead.orgId),
      first_name: (lead.firstName as string) ?? null,
      last_name: (lead.lastName as string) ?? null,
      email: lead.email as string,
      phone: (lead.phone as string) ?? null,
      source: (lead.source as string) ?? null,
      status: lead.status as string,
      assigned_to: (lead.assignedTo as string) ?? null,
      property_interest: (lead.propertyInterest as string) ?? null,
      tags: (lead.tags as string[]) ?? [],
      custom_fields: (lead.customFields as Record<string, unknown>) ?? {},
      notes: (lead.notes as string) ?? null,
      last_contact_at: lead.lastContactAt
        ? new Date(lead.lastContactAt as Date)
        : null,
      created_at: new Date(lead.createdAt as Date),
      updated_at: new Date(lead.updatedAt as Date),
    }
  }

  private formatActivity(lean: object): LeadActivity {
    const activity = lean as Record<string, unknown>
    const id = activity._id ?? activity.id
    return {
      id: String(id),
      org_id: String(activity.orgId),
      lead_id: String(activity.leadId),
      activity_type: activity.activityType as string,
      description: (activity.description as string) ?? null,
      performed_by: (activity.performedBy as string) ?? null,
      metadata: (activity.metadata as Record<string, unknown>) ?? {},
      created_at: new Date(activity.createdAt as Date),
    }
  }
}
