import { Router } from 'express';
import mongoose from 'mongoose';
import { CommunityAliasModel } from '../models/CommunityAlias.js';
import { MlsCityModel } from '../models/City.js';
import { requireAdminApi } from '../middleware/auth.js';
const router = Router();
// ---------------------------------------------------------------------------
// GET /communities/aliases
//
// Returns a paginated list of community aliases, sorted by listing count desc.
// Query params:
//   status   – "pending" | "approved" | "rejected" (default: all)
//   citySlug – filter by city
//   page     – page number (default: 1)
//   limit    – results per page (default: 50, max: 200)
// ---------------------------------------------------------------------------
router.get('/aliases', async (req, res, next) => {
    try {
        const page = Math.max(1, parseInt(String(req.query.page ?? '1'), 10) || 1);
        const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit ?? '50'), 10) || 50));
        const skip = (page - 1) * limit;
        const filter = {};
        if (req.query.status)
            filter.status = req.query.status;
        if (req.query.citySlug)
            filter.citySlug = req.query.citySlug;
        const [aliases, total] = await Promise.all([
            CommunityAliasModel.find(filter)
                .sort({ variantListingCount: -1, citySlug: 1, variantSlug: 1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            CommunityAliasModel.countDocuments(filter),
        ]);
        res.json({ aliases, total, page, limit, numPages: Math.ceil(total / limit) });
    }
    catch (err) {
        next(err);
    }
});
// ---------------------------------------------------------------------------
// GET /communities/canonical-map
//
// Returns a flat map of all APPROVED aliases for use by the frontend redirect
// middleware and sitemap exclusion logic.
//
// Shape:
//   {
//     map: Record<`${citySlug}::${variantSlug}`, {
//       canonicalSlug: string
//       canonicalName: string
//       citySlug: string
//     }>
//   }
//
// This endpoint is intentionally unauthenticated and cached 24h at the frontend.
// ---------------------------------------------------------------------------
router.get('/canonical-map', async (_req, res, next) => {
    try {
        const approved = await CommunityAliasModel.find({ status: 'approved' })
            .select('citySlug variantName variantSlug canonicalSlug canonicalName')
            .lean();
        const map = {};
        for (const alias of approved) {
            const key = `${alias.citySlug}::${alias.variantSlug}`;
            map[key] = {
                canonicalSlug: alias.canonicalSlug,
                canonicalName: alias.canonicalName,
                citySlug: alias.citySlug,
                variantName: alias.variantName,
            };
        }
        res.json({ map });
    }
    catch (err) {
        next(err);
    }
});
// ---------------------------------------------------------------------------
// PATCH /communities/aliases/:id
//
// Update the status of an alias (approve / reject / reset to pending).
// Body: { status: "approved" | "rejected" | "pending" }
// ---------------------------------------------------------------------------
router.patch('/aliases/:id', requireAdminApi, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            res.status(400).json({ error: 'Invalid alias ID' });
            return;
        }
        const { status } = req.body;
        const validStatuses = ['pending', 'approved', 'rejected'];
        if (!status || !validStatuses.includes(status)) {
            res.status(400).json({ error: 'status must be pending | approved | rejected' });
            return;
        }
        const update = { status };
        if (status === 'approved')
            update.approvedAt = new Date();
        if (status === 'rejected')
            update.rejectedAt = new Date();
        if (status === 'pending') {
            update.approvedAt = undefined;
            update.rejectedAt = undefined;
        }
        const alias = await CommunityAliasModel.findByIdAndUpdate(req.params.id, { $set: update }, { new: true }).lean();
        if (!alias) {
            res.status(404).json({ error: 'Alias not found' });
            return;
        }
        res.json({ alias });
    }
    catch (err) {
        next(err);
    }
});
// ---------------------------------------------------------------------------
// PATCH /communities/aliases/bulk
//
// Bulk approve or reject an array of alias IDs.
// Body: { ids: string[]; status: "approved" | "rejected" | "pending" }
// ---------------------------------------------------------------------------
router.patch('/aliases/bulk', requireAdminApi, async (req, res, next) => {
    try {
        const { ids, status } = req.body;
        if (!Array.isArray(ids) || ids.length === 0) {
            res.status(400).json({ error: 'ids must be a non-empty array' });
            return;
        }
        const validStatuses = ['pending', 'approved', 'rejected'];
        if (!status || !validStatuses.includes(status)) {
            res.status(400).json({ error: 'status must be pending | approved | rejected' });
            return;
        }
        const validIds = ids.filter((id) => mongoose.isValidObjectId(id));
        const update = { status };
        if (status === 'approved')
            update.approvedAt = new Date();
        if (status === 'rejected')
            update.rejectedAt = new Date();
        const result = await CommunityAliasModel.updateMany({ _id: { $in: validIds } }, { $set: update });
        res.json({ modifiedCount: result.modifiedCount });
    }
    catch (err) {
        next(err);
    }
});
// ---------------------------------------------------------------------------
// POST /communities/aliases
//
// Manually create an alias (admin override, not auto-detected).
// Body: { citySlug, variantName, canonicalName }
// ---------------------------------------------------------------------------
router.post('/aliases', requireAdminApi, async (req, res, next) => {
    try {
        const { citySlug, variantName, canonicalName } = req.body;
        if (!citySlug || !variantName || !canonicalName) {
            res.status(400).json({ error: 'citySlug, variantName, and canonicalName are required' });
            return;
        }
        const city = await MlsCityModel.findOne({ slug: citySlug }).lean();
        if (!city) {
            res.status(404).json({ error: `City "${citySlug}" not found` });
            return;
        }
        const variantSlug = slugify(variantName);
        const canonicalSlug = slugify(canonicalName);
        if (variantSlug === canonicalSlug) {
            res.status(400).json({ error: 'Variant and canonical resolve to the same slug' });
            return;
        }
        const mergeType = 'manual';
        const alias = await CommunityAliasModel.findOneAndUpdate({ citySlug, variantSlug }, {
            $set: {
                cityId: city._id,
                cityName: city.name,
                variantName,
                variantSlug,
                variantListingCount: 0,
                canonicalName,
                canonicalSlug,
                canonicalListingCount: 0,
                mergeType,
                status: 'approved',
                approvedAt: new Date(),
                autoDetectedAt: new Date(),
            },
        }, { upsert: true, new: true }).lean();
        res.status(201).json({ alias });
    }
    catch (err) {
        next(err);
    }
});
// ---------------------------------------------------------------------------
// DELETE /communities/aliases/:id
//
// Hard-delete an alias record (admin only).
// ---------------------------------------------------------------------------
router.delete('/aliases/:id', requireAdminApi, async (req, res, next) => {
    try {
        if (!mongoose.isValidObjectId(req.params.id)) {
            res.status(400).json({ error: 'Invalid alias ID' });
            return;
        }
        const result = await CommunityAliasModel.findByIdAndDelete(req.params.id);
        if (!result) {
            res.status(404).json({ error: 'Alias not found' });
            return;
        }
        res.json({ ok: true });
    }
    catch (err) {
        next(err);
    }
});
// ---------------------------------------------------------------------------
// Internal helper — same logic as frontend displayNameToSlug
// ---------------------------------------------------------------------------
function slugify(name) {
    return name
        .toLowerCase()
        .trim()
        .replace(/\s+/g, '-')
        .replace(/[^a-z0-9-]/g, '');
}
export default router;
//# sourceMappingURL=communities.js.map