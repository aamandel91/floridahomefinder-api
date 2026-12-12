import { Router } from 'express';
import { tenantContext } from '../middleware/tenantContext.js';
import { ApiError } from '../lib/errors.js';
import { LeadsService } from '../services/leads.js';
import { LeadsRepository } from '../repository/leads.js';
const router = Router();
router.use(tenantContext);
function getService() {
    return new LeadsService(new LeadsRepository());
}
function requireOrgId(req) {
    const orgId = req.orgId;
    if (!orgId) {
        throw new ApiError('Organization context required', { status: 400 });
    }
    return String(orgId);
}
function requireId(req) {
    const id = req.params.id;
    if (!id) {
        throw new ApiError('Id is required', { status: 400 });
    }
    return id;
}
function buildFilters(query) {
    const { status, source, assigned_to, search, tags, date_from, date_to, limit = 20, offset = 0, } = query;
    const filters = {
        limit: Number(limit),
        offset: Number(offset),
    };
    if (status)
        filters.status = status;
    if (source)
        filters.source = source;
    if (assigned_to)
        filters.assigned_to = assigned_to;
    if (search)
        filters.search = search;
    if (date_from)
        filters.date_from = date_from;
    if (date_to)
        filters.date_to = date_to;
    if (tags) {
        filters.tags = (typeof tags === 'string' ? [tags] : tags);
    }
    return filters;
}
router.get('/', async (req, res, next) => {
    try {
        const orgId = requireOrgId(req);
        const filters = buildFilters(req.query);
        const leadsService = getService();
        const result = await leadsService.getLeads(orgId, filters);
        res.json(result);
    }
    catch (err) {
        next(err);
    }
});
router.get('/export.csv', async (req, res, next) => {
    try {
        const orgId = requireOrgId(req);
        const filters = buildFilters({ ...req.query, limit: '10000', offset: '0' });
        const leadsService = getService();
        const { leads } = await leadsService.getLeads(orgId, filters);
        const escape = (v) => {
            const s = v == null ? '' : String(v);
            if (s.includes(',') || s.includes('"') || s.includes('\n')) {
                return `"${s.replace(/"/g, '""')}"`;
            }
            return s;
        };
        const headers = [
            'ID', 'First Name', 'Last Name', 'Email', 'Phone',
            'Source', 'Status', 'Property Interest', 'Tags',
            'Notes', 'Created At',
        ];
        const rows = leads.map((l) => [
            escape(l.id),
            escape(l.first_name),
            escape(l.last_name),
            escape(l.email),
            escape(l.phone),
            escape(l.source),
            escape(l.status),
            escape(l.property_interest),
            escape((l.tags ?? []).join('; ')),
            escape(l.notes),
            escape(l.created_at?.toISOString()),
        ]);
        const csv = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
        const filename = `leads-${new Date().toISOString().slice(0, 10)}.csv`;
        res.setHeader('Content-Type', 'text/csv; charset=utf-8');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        res.send('\uFEFF' + csv); // BOM for Excel UTF-8
    }
    catch (err) {
        next(err);
    }
});
router.get('/stats', async (req, res, next) => {
    try {
        const orgId = requireOrgId(req);
        const leadsService = getService();
        const stats = await leadsService.getStats(orgId);
        res.json(stats);
    }
    catch (err) {
        next(err);
    }
});
router.post('/bulk/update', async (req, res, next) => {
    try {
        const orgId = requireOrgId(req);
        const { lead_ids, updates } = req.body;
        if (!lead_ids || !Array.isArray(lead_ids)) {
            throw new ApiError('lead_ids array is required', { status: 400 });
        }
        if (!updates) {
            throw new ApiError('updates object is required', { status: 400 });
        }
        const leadsService = getService();
        const results = await leadsService.bulkUpdate(orgId, lead_ids.map((id) => String(id)), updates);
        res.json({ updated: results.length, results });
    }
    catch (err) {
        next(err);
    }
});
router.get('/:id', async (req, res, next) => {
    try {
        const orgId = requireOrgId(req);
        const id = requireId(req);
        const leadsService = getService();
        const lead = await leadsService.getLeadById(orgId, id);
        if (!lead) {
            throw new ApiError('Lead not found', { status: 404 });
        }
        res.json(lead);
    }
    catch (err) {
        next(err);
    }
});
router.post('/', async (req, res, next) => {
    try {
        const orgId = requireOrgId(req);
        const leadsService = getService();
        const lead = await leadsService.createLead(orgId, req.body);
        res.json(lead);
    }
    catch (err) {
        next(err);
    }
});
router.patch('/:id', async (req, res, next) => {
    try {
        const orgId = requireOrgId(req);
        const id = requireId(req);
        const leadsService = getService();
        const lead = await leadsService.updateLead(orgId, id, req.body);
        res.json(lead);
    }
    catch (err) {
        next(err);
    }
});
router.delete('/:id', async (req, res, next) => {
    try {
        const orgId = requireOrgId(req);
        const id = requireId(req);
        const leadsService = getService();
        const success = await leadsService.deleteLead(orgId, id);
        res.json({ success });
    }
    catch (err) {
        next(err);
    }
});
router.get('/:id/activities', async (req, res, next) => {
    try {
        const orgId = requireOrgId(req);
        const id = requireId(req);
        const leadsService = getService();
        const activities = await leadsService.getActivities(orgId, id);
        res.json(activities);
    }
    catch (err) {
        next(err);
    }
});
router.post('/:id/activities', async (req, res, next) => {
    try {
        const orgId = requireOrgId(req);
        const id = requireId(req);
        const performedBy = req.user?.email;
        const { activity_type, description, metadata } = req.body;
        if (!activity_type) {
            throw new ApiError('activity_type is required', { status: 400 });
        }
        const activityInput = { activity_type };
        if (description !== undefined)
            activityInput.description = description;
        if (metadata !== undefined)
            activityInput.metadata = metadata;
        const leadsService = getService();
        const activity = await leadsService.addActivity(orgId, id, activityInput, performedBy);
        res.json(activity);
    }
    catch (err) {
        next(err);
    }
});
export default router;
//# sourceMappingURL=leads.js.map