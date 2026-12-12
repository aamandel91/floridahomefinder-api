import Joi from 'joi';
const tenantScope = Joi.string().valid('countryclub', 'floridahomefinder', 'both');
const stringList = Joi.array().items(Joi.string().trim()).default([]);
export const listTeamSchema = Joi.object({
    tenant: tenantScope.optional(),
    active: Joi.boolean().optional(),
});
export const teamSlugSchema = Joi.object({
    slug: Joi.string().trim().required(),
});
export const createTeamMemberSchema = Joi.object({
    tenant_scope: tenantScope.default('both'),
    slug: Joi.string().trim().lowercase().optional(),
    full_name: Joi.string().trim().min(2).max(120).required(),
    title: Joi.string().trim().max(120).allow('', null).optional(),
    license_number: Joi.string().trim().max(40).allow('', null).optional(),
    // Absolute https URLs (Firebase uploads) or site-relative paths (/images/team/…).
    headshot_url: Joi.string()
        .trim()
        .allow('', null)
        .optional()
        .custom((value, helpers) => {
        if (value == null || value === '')
            return value;
        if (typeof value === 'string' && value.startsWith('/'))
            return value;
        try {
            // eslint-disable-next-line no-new
            new URL(value);
            return value;
        }
        catch {
            return helpers.error('string.uri');
        }
    }),
    bio: Joi.string().allow('', null).optional(),
    phone_e164: Joi.string().trim().max(20).allow('', null).optional(),
    email: Joi.string().trim().email().allow('', null).optional(),
    languages: stringList,
    service_area_city_slugs: stringList,
    club_slugs: stringList,
    social_links: Joi.object().pattern(Joi.string(), Joi.string().allow('')).optional(),
    repliers_agent_ids: stringList,
    sort_order: Joi.number().integer().min(0).optional(),
    active: Joi.boolean().optional(),
});
export const updateTeamMemberSchema = createTeamMemberSchema.fork(['full_name'], (field) => field.optional());
//# sourceMappingURL=team.js.map