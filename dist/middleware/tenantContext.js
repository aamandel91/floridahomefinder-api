import { OrganizationModel } from '../models/Organization.js';
export async function tenantContext(req, _res, next) {
    try {
        // Use orgId from JWT if present
        if (req.user?.orgId) {
            req.orgId = req.user.orgId;
            next();
            return;
        }
        // Try to resolve from hostname
        const hostname = req.hostname;
        if (hostname && hostname !== 'localhost') {
            const org = await OrganizationModel.findOne({
                $or: [{ primaryDomain: hostname }, { customDomain: hostname }]
            }).select('_id').lean();
            if (org) {
                req.orgId = org._id.toString();
            }
        }
        // Fallback to default org, then first available org
        if (!req.orgId) {
            const defaultOrg = await OrganizationModel.findOne({ slug: 'default' }).select('_id').lean()
                ?? await OrganizationModel.findOne({}).select('_id').lean();
            if (defaultOrg) {
                req.orgId = defaultOrg._id.toString();
            }
        }
        next();
    }
    catch (err) {
        next(err);
    }
}
//# sourceMappingURL=tenantContext.js.map