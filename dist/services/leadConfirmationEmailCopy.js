const DOC_LABELS = {
    sellers_disclosure: "Seller's Disclosure",
    survey: 'Property Survey',
    floor_plan: 'Floor Plan',
    cma: 'Comparative Market Analysis',
};
function formatTourSlot(input) {
    const cf = input.customFields;
    if (!cf)
        return undefined;
    const date = cf['preferred_tour_date'] ?? cf['preferred_call_date'];
    const time = cf['preferred_tour_time'] ?? cf['preferred_call_time'];
    if (!date && !time)
        return undefined;
    const parts = [date, time].filter(Boolean).map(String);
    return parts.join(' · ');
}
export function formatLeadConfirmationSummary(input) {
    const lines = [];
    const address = input.propertyAddress?.trim();
    if (address)
        lines.push(`Property: ${address}`);
    if (input.mlsNumber)
        lines.push(`MLS#: ${input.mlsNumber}`);
    const docType = input.customFields?.['document_type'];
    if (docType) {
        const label = DOC_LABELS[String(docType)] ?? String(docType);
        lines.push(`Document requested: ${label}`);
    }
    const slot = formatTourSlot(input);
    if (slot) {
        const label = input.formType === 'financing_request'
            ? 'Preferred call time'
            : 'Preferred tour time';
        lines.push(`${label}: ${slot}`);
    }
    if (lines.length === 0 && input.message) {
        lines.push(input.message.split('\n')[0].slice(0, 240));
    }
    return lines.join('\n');
}
//# sourceMappingURL=leadConfirmationEmailCopy.js.map