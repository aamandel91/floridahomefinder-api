import { Router } from 'express';
import { requireAuth, optionalAuth } from '../middleware/auth.js';
import { siteSavedSearchDigestService } from '../services/instances.js';
import { SiteUserModel } from '../models/SiteUser.js';
import { isSiteDigestSearchId } from '../services/siteSavedSearchDigest.js';
const router = Router();
function siteUserMongoId(req) {
    if (req.user?.role !== 'site_user')
        return null;
    const userId = req.user.userId ?? req.user.sub;
    return userId ? String(userId) : null;
}
/** True when this request should create a Mongo daily digest (never Repliers). */
function isSiteDigestCreate(req) {
    // Map / account site flow always uses digests.
    if (req.user?.role === 'site_user')
        return true;
    // Explicit opt-in from clients that send recipientEmail without Repliers.
    const body = (req.body || {});
    return (typeof body['recipientEmail'] === 'string' &&
        Boolean(body['recipientEmail'].trim()));
}
function filtersFromCreateBody(body) {
    if (body['customFilters'] && typeof body['customFilters'] === 'object') {
        return body['customFilters'];
    }
    const filters = {};
    const listingStatus = body['type'] === 'lease' ? 'rent' : 'active';
    filters['listingStatus'] = listingStatus;
    if (body['minBeds'] != null)
        filters['minBeds'] = body['minBeds'];
    if (body['minBaths'] != null)
        filters['minBaths'] = body['minBaths'];
    if (body['minPrice'] != null)
        filters['minPrice'] = body['minPrice'];
    if (body['maxPrice'] != null)
        filters['maxPrice'] = body['maxPrice'];
    if (body['minGarageSpaces'] != null)
        filters['minGarageSpaces'] = body['minGarageSpaces'];
    if (body['minParkingSpaces'] != null)
        filters['minParkingSpaces'] = body['minParkingSpaces'];
    if (body['maxMaintenanceFee'] != null)
        filters['maxMaintenanceFee'] = body['maxMaintenanceFee'];
    if (body['cities'])
        filters['city'] = body['cities'];
    if (body['neighborhoods']) {
        const n = body['neighborhoods'];
        filters['neighborhood'] =
            typeof n === 'string'
                ? n
                    .split(',')
                    .map((s) => s.trim())
                    .filter(Boolean)
                : n;
    }
    if (body['styles'])
        filters['style'] = body['styles'];
    if (body['waterfront'])
        filters['waterfront'] = body['waterfront'];
    if (body['class'])
        filters['class'] = body['class'];
    return filters;
}
function polygonsFromCreateBody(body) {
    const zones = [];
    const map = body['map'];
    if (Array.isArray(map)) {
        for (const ring of map) {
            if (Array.isArray(ring) && ring.length) {
                zones.push({ type: 'include', coords: ring });
            }
        }
    }
    const excludes = body['excludePolygons'];
    if (Array.isArray(excludes)) {
        for (const ring of excludes) {
            if (Array.isArray(ring) && ring.length) {
                zones.push({ type: 'exclude', coords: ring });
            }
        }
    }
    return zones;
}
router.post('/', requireAuth, async (req, res, next) => {
    try {
        // Site map/account saves (self or for client) → Mongo daily digest only.
        // No Repliers POST /searches.
        if (isSiteDigestCreate(req)) {
            const body = (req.body || {});
            const name = typeof body['name'] === 'string' && body['name'].trim()
                ? body['name'].trim()
                : 'My Saved Search';
            const recipientEmailRaw = typeof body['recipientEmail'] === 'string'
                ? body['recipientEmail'].trim()
                : '';
            const recipientName = typeof body['recipientName'] === 'string'
                ? body['recipientName'].trim()
                : undefined;
            const recipientPhone = typeof body['recipientPhone'] === 'string'
                ? body['recipientPhone'].trim()
                : undefined;
            const actorId = siteUserMongoId(req);
            let email = recipientEmailRaw;
            let userId;
            let fullName = recipientName;
            if (!recipientEmailRaw) {
                // Self-save: digest for the signed-in site user.
                if (!actorId) {
                    return res
                        .status(400)
                        .json({ message: 'Site user id missing from token.' });
                }
                const siteUser = await SiteUserModel.findById(actorId)
                    .select('email name')
                    .lean();
                email =
                    siteUser?.email ||
                        (typeof req.user?.email === 'string' ? req.user.email : '');
                userId = actorId;
                fullName = siteUser?.name || fullName;
            }
            // else: save-for-client — find/create SiteUser by recipient email.
            if (!email) {
                return res.status(400).json({
                    message: 'Email required to create a saved-search digest (include recipientEmail for clients).',
                });
            }
            const result = await siteSavedSearchDigestService.create({
                userId,
                email,
                name,
                fullName,
                phone: recipientPhone,
                filters: filtersFromCreateBody(body),
                polygons: polygonsFromCreateBody(body),
            });
            return res.status(201).json(result);
        }
        return res.status(400).json({
            message: 'Saved searches use the daily digest path. Sign in as a site user or pass recipientEmail.',
        });
    }
    catch (err) {
        next(err);
    }
});
router.patch('/:searchId', requireAuth, async (req, res, next) => {
    try {
        const searchId = String(req.params.searchId || '');
        if (isSiteDigestSearchId(searchId)) {
            const userId = siteUserMongoId(req);
            if (!userId) {
                return res.status(403).json({ message: 'Forbidden' });
            }
            const body = (req.body || {});
            // Criteria edits send the full create-shaped body (minPrice is a
            // required field there); name/status-only patches omit it.
            const hasCriteria = body['customFilters'] != null ||
                body['minPrice'] != null ||
                body['maxPrice'] != null ||
                body['map'] != null;
            const updated = await siteSavedSearchDigestService.update(searchId, userId, {
                name: typeof body['name'] === 'string' ? body['name'] : undefined,
                deliveryStatus: body['status'] === false
                    ? 'paused'
                    : body['status'] === true
                        ? 'active'
                        : undefined,
                criteria: hasCriteria
                    ? {
                        filters: filtersFromCreateBody(body),
                        polygons: polygonsFromCreateBody(body),
                    }
                    : undefined,
            });
            if (!updated) {
                return res.status(404).json({ message: 'Saved search not found' });
            }
            return res.json(updated);
        }
        return res.status(400).json({
            message: 'Only daily-digest saved searches can be updated.',
        });
    }
    catch (err) {
        next(err);
    }
});
router.get('/', requireAuth, async (req, res, next) => {
    try {
        // Site users: Mongo digests only (no Repliers /searches list).
        if (req.user?.role === 'site_user') {
            const userId = siteUserMongoId(req);
            if (!userId) {
                return res
                    .status(400)
                    .json({ message: 'Site user id missing from token.' });
            }
            const digests = await siteSavedSearchDigestService.listForUser(userId);
            return res.json({
                page: 1,
                numPages: 1,
                pageSize: digests.length,
                count: digests.length,
                searches: digests,
            });
        }
        return res.status(400).json({
            message: 'Saved searches are available for site users via daily digests.',
        });
    }
    catch (err) {
        next(err);
    }
});
router.delete('/:searchId', requireAuth, async (req, res, next) => {
    try {
        const searchId = String(req.params.searchId || '');
        if (isSiteDigestSearchId(searchId)) {
            const userId = siteUserMongoId(req);
            if (!userId) {
                return res.status(403).json({ message: 'Forbidden' });
            }
            const ok = await siteSavedSearchDigestService.delete(searchId, userId);
            if (!ok) {
                return res.status(404).json({ message: 'Saved search not found' });
            }
            return res.json({ ok: true });
        }
        return res.status(400).json({
            message: 'Only daily-digest saved searches can be deleted.',
        });
    }
    catch (err) {
        next(err);
    }
});
router.get('/:searchId', optionalAuth, async (req, res, next) => {
    try {
        const searchId = String(req.params.searchId || '');
        if (isSiteDigestSearchId(searchId)) {
            const userId = siteUserMongoId(req);
            if (!userId) {
                return res.status(401).json({ message: 'Unauthorized' });
            }
            const doc = await siteSavedSearchDigestService.getOne(searchId, userId);
            if (!doc) {
                return res.status(404).json({ message: 'Saved search not found' });
            }
            return res.json(doc);
        }
        return res.status(404).json({ message: 'Saved search not found' });
    }
    catch (err) {
        next(err);
    }
});
router.get('/:searchId/matches', requireAuth, async (req, res, next) => {
    try {
        const searchId = String(req.params.searchId || '');
        if (isSiteDigestSearchId(searchId)) {
            const userId = siteUserMongoId(req);
            if (!userId) {
                return res.status(403).json({ message: 'Forbidden' });
            }
            const updates = await siteSavedSearchDigestService.getUpdates(searchId, userId);
            if (!updates) {
                return res.status(404).json({ message: 'Saved search not found' });
            }
            return res.json({
                page: 1,
                numPages: 1,
                pageSize: updates.updateMlsNumbers.length,
                count: updates.updateMlsNumbers.length,
                matches: updates.updateMlsNumbers.map((mlsNumber) => ({ mlsNumber })),
                pendingMlsNumbers: updates.pendingMlsNumbers,
                lastDigestMlsNumbers: updates.lastDigestMlsNumbers,
                updateMlsNumbers: updates.updateMlsNumbers,
                newCount: updates.newCount,
                pendingCount: updates.pendingCount,
                lastDigestAt: updates.lastDigestAt,
                lastAlertedAt: updates.lastAlertedAt,
                name: updates.name,
            });
        }
        return res.status(404).json({ message: 'Saved search not found' });
    }
    catch (err) {
        next(err);
    }
});
export default router;
//# sourceMappingURL=searches.js.map