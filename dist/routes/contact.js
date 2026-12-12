import { Router } from 'express';
import Joi from 'joi';
import { optionalAuth } from '../middleware/auth.js';
import { maybeClientId } from '../lib/utils.js';
import { contactContactusSchema, contactRequestInfoSchema, contactScheduleEstimateSchema, contactScheduleSchema, } from '../validate/contact.js';
import { contactService } from '../services/instances.js';
import { LeadsService } from '../services/leads.js';
import { LeadsRepository } from '../repository/leads.js';
import { OrganizationModel } from '../models/Organization.js';
import { ApiError } from '../lib/errors.js';
/** Resolves the organisation ID for public (unauthenticated) requests.
 *  Priority: JWT orgId → hostname match → first org in DB. */
async function resolveOrgId(req) {
    if (req.orgId)
        return String(req.orgId);
    const hostname = req.hostname;
    if (hostname && hostname !== 'localhost') {
        const org = await OrganizationModel.findOne({
            $or: [{ primaryDomain: hostname }, { customDomain: hostname }],
        }).select('_id').lean();
        if (org)
            return String(org._id);
    }
    // Fallback: default slug or first org in DB
    const org = await OrganizationModel.findOne({ slug: 'default' }).select('_id').lean()
        ?? await OrganizationModel.findOne({}).sort({ _id: 1 }).select('_id').lean();
    return org ? String(org._id) : undefined;
}
const router = Router();
const estimateLeadSchema = Joi.object({
    first_name: Joi.string().max(100).optional(),
    last_name: Joi.string().max(100).optional(),
    name: Joi.string().max(200).optional(),
    email: Joi.string().email().required(),
    phone: Joi.string().max(30).optional(),
    address: Joi.string().max(500).optional(),
    city: Joi.string().max(100).optional(),
    state: Joi.string().max(50).optional(),
    zip: Joi.string().max(20).optional(),
    property_type: Joi.string().max(100).optional(),
    bedrooms: Joi.number().optional(),
    bathrooms: Joi.number().optional(),
    sqft: Joi.number().optional(),
    notes: Joi.string().max(1000).optional(),
    gclid: Joi.string().max(512).optional(),
    gbraid: Joi.string().max(512).optional(),
    wbraid: Joi.string().max(512).optional(),
    utm_source: Joi.string().max(200).optional(),
    utm_medium: Joi.string().max(200).optional(),
    utm_campaign: Joi.string().max(200).optional(),
    utm_content: Joi.string().max(200).optional(),
    utm_term: Joi.string().max(200).optional(),
});
function getService() {
    return contactService;
}
router.post('/contactus', optionalAuth, async (req, res, next) => {
    try {
        const { error, value } = contactContactusSchema.validate({
            ...req.body,
            clientId: maybeClientId(req.user?.sub),
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        const contactService = getService();
        await contactService.contactUs(value);
        res.json('OK');
        // TODO: events collection
    }
    catch (err) {
        next(err);
    }
});
router.post('/schedule', optionalAuth, async (req, res, next) => {
    try {
        const { error, value } = contactScheduleSchema.validate({
            ...req.body,
            clientId: maybeClientId(req.user?.sub),
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        const contactService = getService();
        await contactService.schedule(value);
        res.json('OK');
        // TODO: events collection
    }
    catch (err) {
        next(err);
    }
});
router.post('/schedule/estimate', optionalAuth, async (req, res, next) => {
    try {
        const { error, value } = contactScheduleEstimateSchema.validate({
            ...req.body,
            clientId: maybeClientId(req.user?.sub),
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        const contactService = getService();
        await contactService.scheduleEstimate(value);
        res.json('OK');
    }
    catch (err) {
        next(err);
    }
});
router.post('/requestinfo', optionalAuth, async (req, res, next) => {
    try {
        const { error, value } = contactRequestInfoSchema.validate({
            ...req.body,
            clientId: maybeClientId(req.user?.sub),
        });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        const contactService = getService();
        await contactService.requestInfo(value);
        res.json('OK');
        // TODO: events collection
    }
    catch (err) {
        next(err);
    }
});
router.post('/estimate-lead', async (req, res, next) => {
    try {
        const { error, value } = estimateLeadSchema.validate(req.body, { abortEarly: false });
        if (error) {
            return res.status(400).json({ message: error.message });
        }
        const orgId = await resolveOrgId(req);
        if (!orgId) {
            throw new ApiError('Organization context required', { status: 500 });
        }
        // Split name into first/last if only name is provided
        let firstName = value.first_name;
        let lastName = value.last_name;
        if (!firstName && !lastName && value.name) {
            const parts = String(value.name).trim().split(/\s+/);
            firstName = parts[0];
            lastName = parts.slice(1).join(' ') || undefined;
        }
        const addressLine = [value.address, value.city, value.state, value.zip]
            .filter(Boolean)
            .join(', ');
        const leadsService = new LeadsService(new LeadsRepository());
        const lead = await leadsService.createLead(orgId, {
            first_name: firstName,
            last_name: lastName,
            email: value.email,
            phone: value.phone,
            source: 'home_estimate',
            status: 'new',
            property_interest: addressLine || undefined,
            tags: ['seller_lead', 'home_estimate'],
            custom_fields: {
                address: value.address,
                city: value.city,
                state: value.state,
                zip: value.zip,
                property_type: value.property_type,
                bedrooms: value.bedrooms,
                bathrooms: value.bathrooms,
                sqft: value.sqft,
                gclid: value.gclid,
                gbraid: value.gbraid,
                wbraid: value.wbraid,
                utm_source: value.utm_source,
                utm_medium: value.utm_medium,
                utm_campaign: value.utm_campaign,
                utm_content: value.utm_content,
                utm_term: value.utm_term,
            },
        });
        res.json({ id: String(lead.id) });
    }
    catch (err) {
        next(err);
    }
});
export default router;
//# sourceMappingURL=contact.js.map