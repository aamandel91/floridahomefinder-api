/** ID of the CRM event created for this submission, when the response has one. */
export declare function eventIdFrom(raw: unknown): string;
/**
 * One ID per lead submission. Prefer the CRM event ID. Never reuse the
 * person's stable ID when the event response does not include its own.
 */
export declare function submissionIdForLead(eventBody: unknown, personId: string): string;
//# sourceMappingURL=suresendSubmissionId.d.ts.map