/** Tags that qualify a contact for the standard website buyer automation/drip. */
export const BUYER_DRIP_TRIGGER_TAGS = new Set([
    'website_lead',
    'Website Prequalification Requested',
    'contact_form',
]);
export function readPersonLeadRoutingState(raw) {
    if (!raw)
        return {};
    const stageRaw = raw.stage;
    const stage = typeof stageRaw === 'string' && stageRaw.trim()
        ? stageRaw.trim()
        : stageRaw &&
            typeof stageRaw === 'object' &&
            typeof stageRaw.name === 'string' &&
            stageRaw.name.trim()
            ? stageRaw.name.trim()
            : undefined;
    const assignedRaw = raw.assignedUserId;
    const assignedUserId = assignedRaw != null && String(assignedRaw).trim()
        ? String(assignedRaw).trim()
        : undefined;
    return { stage, assignedUserId };
}
/**
 * Fill default stage and assignee without overwriting explicit input or existing CRM values.
 */
export function mergeLeadRoutingFields(opts) {
    const out = {};
    const explicitAssign = opts.inputAssignedUserId?.trim();
    if (explicitAssign) {
        out.assignedUserId = explicitAssign;
    }
    else if (opts.isNew || !opts.existing?.assignedUserId?.trim()) {
        const fallback = opts.defaultAssignedUserId?.trim();
        if (fallback)
            out.assignedUserId = fallback;
    }
    const defaultStage = opts.defaultStage.trim();
    if (defaultStage && (opts.isNew || !opts.existing?.stage?.trim())) {
        out.stage = defaultStage;
    }
    return out;
}
export function shouldEnrollBuyerAutomation(tags, automationId) {
    if (!automationId.trim())
        return false;
    return tags.some((tag) => BUYER_DRIP_TRIGGER_TAGS.has(tag));
}
//# sourceMappingURL=suresendLeadDefaults.js.map