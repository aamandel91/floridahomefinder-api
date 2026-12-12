import { randomUUID } from 'node:crypto';
function nestedRecord(value) {
    return value && typeof value === 'object' ? value : null;
}
/** ID of the CRM event created for this submission, when the response has one. */
export function eventIdFrom(raw) {
    const record = nestedRecord(raw);
    if (!record)
        return '';
    const nested = nestedRecord(record.data) ?? nestedRecord(record.event) ?? record;
    const id = nested.id;
    if (typeof id === 'string' && id.trim())
        return id.trim();
    if (typeof id === 'number' && Number.isFinite(id))
        return String(id);
    return '';
}
/**
 * One ID per lead submission. Prefer the CRM event ID. Never reuse the
 * person's stable ID when the event response does not include its own.
 */
export function submissionIdForLead(eventBody, personId) {
    const eventId = eventIdFrom(eventBody);
    if (eventId && eventId !== personId)
        return eventId;
    return randomUUID();
}
//# sourceMappingURL=suresendSubmissionId.js.map