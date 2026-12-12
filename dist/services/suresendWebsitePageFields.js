/** SureSend people field (GET /api/partner/customFields). */
export const LANDING_PAGE_FIELD = 'landing_page';
export const WEBSITE_REGISTRATION_PAGE_FIELD = 'website_registration_page';
export const LANDING_REFERRER_FIELD = 'landing_referrer';
/** First-touch attribution — never overwrite once set on the person. */
export const FIRST_TOUCH_UTM_FIELDS = [
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_content',
    'utm_term',
];
export const FIRST_TOUCH_CLICK_ID_FIELDS = [
    'gclid',
    'gbraid',
    'wbraid',
];
const FIRST_TOUCH_FIELDS = [
    LANDING_PAGE_FIELD,
    LANDING_REFERRER_FIELD,
    ...FIRST_TOUCH_UTM_FIELDS,
    ...FIRST_TOUCH_CLICK_ID_FIELDS,
];
/** @deprecated Use {@link LANDING_PAGE_FIELD}. Queued leads may still carry the old key. */
export const WEBSITE_LANDING_PAGE_FIELD = 'website_landing_page';
/** Sources that may set {@link WEBSITE_REGISTRATION_PAGE_FIELD} on the person. */
export const REGISTRATION_PAGE_SOURCES = new Set([
    'registration_step1',
    'registration_step2',
]);
export function isEmptySureSendCustomValue(value) {
    if (value == null)
        return true;
    if (typeof value === 'string')
        return !value.trim();
    return false;
}
/**
 * Preserve first-touch landing and registration URLs on existing contacts.
 */
export function applyWebsitePageFieldPolicy(fields, options) {
    const out = { ...fields };
    let formSubmitPage;
    for (const key of FIRST_TOUCH_FIELDS) {
        if (out[key] !== undefined &&
            !isEmptySureSendCustomValue(options.existing?.[key])) {
            delete out[key];
        }
    }
    const reg = out[WEBSITE_REGISTRATION_PAGE_FIELD];
    if (reg !== undefined) {
        const isRegistrationSource = Boolean(options.source) &&
            REGISTRATION_PAGE_SOURCES.has(options.source);
        const existingReg = options.existing?.[WEBSITE_REGISTRATION_PAGE_FIELD];
        if (!isRegistrationSource) {
            delete out[WEBSITE_REGISTRATION_PAGE_FIELD];
            if (typeof reg === 'string' && reg.trim())
                formSubmitPage = reg.trim();
        }
        else if (!isEmptySureSendCustomValue(existingReg)) {
            delete out[WEBSITE_REGISTRATION_PAGE_FIELD];
        }
    }
    return formSubmitPage
        ? { customFields: out, formSubmitPage }
        : { customFields: out };
}
//# sourceMappingURL=suresendWebsitePageFields.js.map