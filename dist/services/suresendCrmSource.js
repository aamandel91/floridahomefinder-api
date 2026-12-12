import { tenant } from '../config/tenant.config.js';
/** SureSend person source — must match an existing CRM source name. */
export const SURESEND_SOURCE_CHATGPT = 'ChatGPT';
const PAID_UTM_MEDIUMS = new Set([
    'cpc',
    'ppc',
    'paid',
    'paidsearch',
    'cpm',
    'banner',
    'paidsocial',
]);
function isPaidUtmMedium(medium) {
    const value = medium?.trim().toLowerCase();
    if (!value)
        return false;
    if (PAID_UTM_MEDIUMS.has(value))
        return true;
    return value.includes('paid');
}
/** PPC visit (Google Ads click IDs or paid UTM medium), aligned with frontend trafficSource. */
export function isLeadPpcTraffic(input) {
    if (input.trafficType === 'ppc')
        return true;
    if (input.gclid?.trim() || input.gbraid?.trim() || input.wbraid?.trim()) {
        return true;
    }
    if (isPaidUtmMedium(input.utm?.medium))
        return true;
    const cfMedium = input.customFields?.utm_medium;
    if (typeof cfMedium === 'string' && isPaidUtmMedium(cfMedium))
        return true;
    return false;
}
/** SureSend person `source` — e.g. floridacountryclubhomes.com - Google Ads. */
export function resolveSureSendPersonSource(input) {
    const channel = isLeadPpcTraffic(input) ? 'Google Ads' : 'Organic';
    return `${tenant.brand.domain} - ${channel}`;
}
export function isChatGptUtmSource(raw) {
    const value = raw?.trim();
    if (!value)
        return false;
    const lowered = value.toLowerCase();
    if (lowered === 'chatgpt' || lowered === 'openai')
        return true;
    if (lowered === 'chatgpt.com')
        return true;
    try {
        const url = lowered.includes('://') ? new URL(lowered) : new URL(`https://${lowered}`);
        const host = url.hostname.toLowerCase();
        return host === 'chatgpt.com' || host.endsWith('.chatgpt.com');
    }
    catch {
        return lowered.includes('chatgpt');
    }
}
export function firstTouchUtmSourceFromLead(input) {
    const fromUtm = input.utm?.source?.trim();
    if (fromUtm)
        return fromUtm;
    const cf = input.customFields?.utm_source;
    return typeof cf === 'string' && cf.trim() ? cf.trim() : undefined;
}
/**
 * When true, keep the person's existing CRM source on update (e.g. Zillow)
 * and record the ChatGPT visit in the Website session note instead.
 */
export function preserveExistingCrmSourceForChatGptVisit(existingSource) {
    const existing = existingSource?.trim();
    if (!existing)
        return false;
    if (existing === SURESEND_SOURCE_CHATGPT)
        return true;
    if (existing.toLowerCase() === 'website')
        return false;
    return true;
}
export const CHATGPT_VISIT_NOTE_LINE = 'This visit is attributed to ChatGPT (first-touch UTM).';
//# sourceMappingURL=suresendCrmSource.js.map