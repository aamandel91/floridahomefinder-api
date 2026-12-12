/**
 * BACKEND TENANT CONFIG SELECTOR — mirrors the frontend tenant brand fields.
 *
 * Backend needs brand identity (team name, leader, years experience,
 * brokerage, site name) for AI prompt context, plus contact & repliers infra
 * used by listing-alerts plumbing (SendGrid sender, inbound reply domain,
 * default Repliers agent). Per-brand values live in
 * backend/src/config/tenants/<brand>.ts; this file defines the shape and
 * selects the active brand at startup based on APP_TENANT.
 *
 * The backend cannot read NEXT_PUBLIC_* (those are frontend build-time vars),
 * so it uses APP_TENANT with the same accepted values and default as the
 * frontend's NEXT_PUBLIC_TENANT.
 *
 * Accepted APP_TENANT values:
 *   countryclub  (default — used when unset or unrecognized)
 *   floridahomefinder
 *
 * Optional SITE_URL overrides brand.siteUrl (digest / magic-link links).
 * Example: SITE_URL=https://florida-homes-frontend.vercel.app
 *
 * To customize a brand: edit backend/src/config/tenants/<brand>.ts AND the
 * matching frontend src/configs/tenants/<brand>.ts (until a shared workspace
 * exists, the backend mirrors brand fields).
 */
import { tenant as floridahomefinder } from './tenants/floridahomefinder.js';
import { tenant as countryclub } from './tenants/countryclub.js';
const TENANTS = {
    floridahomefinder,
    countryclub
};
const DEFAULT_TENANT = 'countryclub';
const requested = process.env['APP_TENANT'];
// Unknown/unset values fall back to the default brand.
const selectedTenant = requested && requested in TENANTS
    ? TENANTS[requested]
    : TENANTS[DEFAULT_TENANT];
/** Public frontend origin for emails / magic links. Trailing slash stripped. */
function resolveSiteUrl(fallback) {
    const fromEnv = process.env['SITE_URL']?.trim();
    if (!fromEnv)
        return fallback.replace(/\/$/, '');
    try {
        const url = new URL(fromEnv);
        if (url.protocol !== 'http:' && url.protocol !== 'https:') {
            return fallback.replace(/\/$/, '');
        }
        return url.origin;
    }
    catch {
        return fallback.replace(/\/$/, '');
    }
}
export const tenant = {
    ...selectedTenant,
    brand: {
        ...selectedTenant.brand,
        siteUrl: resolveSiteUrl(selectedTenant.brand.siteUrl),
    },
};
//# sourceMappingURL=tenant.config.js.map