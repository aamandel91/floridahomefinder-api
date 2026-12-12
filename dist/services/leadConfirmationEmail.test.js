/**
 * Run: node --import tsx/esm --test src/services/leadConfirmationEmail.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatLeadConfirmationSummary } from './leadConfirmationEmailCopy.js';
describe('formatLeadConfirmationSummary', () => {
    it('includes tour slot and property', () => {
        const summary = formatLeadConfirmationSummary({
            email: 'a@b.com',
            formType: 'tour_request',
            propertyAddress: '123 Main St',
            customFields: {
                preferred_tour_date: '2026-03-20',
                preferred_tour_time: 'Afternoon',
            },
        });
        assert.match(summary, /123 Main St/);
        assert.match(summary, /2026-03-20 · Afternoon/);
    });
    it('names the requested document', () => {
        const summary = formatLeadConfirmationSummary({
            email: 'a@b.com',
            formType: 'documents_request',
            propertyAddress: '456 Oak',
            customFields: { document_type: 'survey' },
        });
        assert.match(summary, /Property Survey/);
        assert.match(summary, /456 Oak/);
    });
});
//# sourceMappingURL=leadConfirmationEmail.test.js.map