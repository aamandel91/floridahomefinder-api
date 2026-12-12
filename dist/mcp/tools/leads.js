import { z } from 'zod';
import mongoose from 'mongoose';
import { LeadModel } from '../../models/Lead.js';
import { jsonResult, clampLimit } from './helpers.js';
/**
 * Leads are intentionally read-only over MCP: contact data is sensitive and
 * lead mutation flows (assignment, tagging, CRM sync) live in the admin panel.
 */
export function registerLeadTools(server, _ctx, _auth) {
    server.registerTool('list_leads', {
        title: 'List leads (read-only)',
        description: 'Lists CRM leads with filters. Sorted by newest first.',
        inputSchema: {
            status: z.string().optional().describe('e.g. "new", "contacted", "closed"'),
            source: z.string().optional(),
            search: z.string().optional().describe('Substring match on name, email or phone'),
            tags: z.array(z.string()).optional(),
            date_from: z.string().optional().describe('ISO date, created on/after'),
            date_to: z.string().optional().describe('ISO date, created on/before'),
            limit: z.number().optional(),
            offset: z.number().optional(),
        },
    }, async ({ status, source, search, tags, date_from, date_to, limit, offset }) => {
        const query = {};
        if (status)
            query.status = status;
        if (source)
            query.source = source;
        if (tags?.length)
            query.tags = { $in: tags };
        if (date_from || date_to) {
            query.createdAt = {
                ...(date_from ? { $gte: new Date(date_from) } : {}),
                ...(date_to ? { $lte: new Date(date_to) } : {}),
            };
        }
        if (search) {
            const rx = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
            query.$or = [{ firstName: rx }, { lastName: rx }, { email: rx }, { phone: rx }];
        }
        const lim = clampLimit(limit, 25, 100);
        const [leads, total] = await Promise.all([
            LeadModel.find(query).sort({ createdAt: -1 }).skip(offset ?? 0).limit(lim).lean(),
            LeadModel.countDocuments(query),
        ]);
        return jsonResult({ total, count: leads.length, leads });
    });
    server.registerTool('get_lead', {
        title: 'Get lead (read-only)',
        description: 'Gets one lead by Mongo id.',
        inputSchema: { id: z.string() },
    }, async ({ id }) => {
        if (!mongoose.Types.ObjectId.isValid(id))
            throw new Error('Invalid lead id');
        const lead = await LeadModel.findById(id).lean();
        if (!lead)
            throw new Error('Lead not found');
        return jsonResult(lead);
    });
    server.registerTool('get_lead_stats', {
        title: 'Lead stats (read-only)',
        description: 'Aggregate lead counts: total, created in the last 30 days, breakdown by status and ' +
            'by source. Handy for “how is the pipeline doing” questions.',
    }, async () => {
        const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
        const [total, recent, byStatus, bySource] = await Promise.all([
            LeadModel.countDocuments({}),
            LeadModel.countDocuments({ createdAt: { $gte: thirtyDaysAgo } }),
            LeadModel.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
            LeadModel.aggregate([{ $group: { _id: '$source', count: { $sum: 1 } } }, { $sort: { count: -1 } }, { $limit: 20 }]),
        ]);
        return jsonResult({
            total,
            createdLast30Days: recent,
            byStatus: Object.fromEntries(byStatus.map((r) => [r._id ?? 'unknown', r.count])),
            bySource: Object.fromEntries(bySource.map((r) => [r._id ?? 'unknown', r.count])),
        });
    });
}
//# sourceMappingURL=leads.js.map