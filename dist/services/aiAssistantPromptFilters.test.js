/**
 * Run: node --import tsx/esm --test src/services/aiAssistantPromptFilters.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyPromptFilters, describeAppliedFilters, } from './aiAssistantPromptFilters.js';
describe('applyPromptFilters schoolRating (SR-74)', () => {
    it('maps A-rated / top-rated / excellent schools to schoolRating 8', () => {
        for (const prompt of [
            'A-rated schools',
            'homes with A-rated schools',
            'Show me homes with A rated schools in Boca',
            'top-rated schools',
            'excellent schools',
            'schools that are A-rated',
            'A+ schools',
            'grade A schools',
            'highly rated schools',
        ]) {
            assert.equal(applyPromptFilters(prompt, {}).schoolRating, 8, prompt);
        }
    });
    it('maps good school district to schoolRating 6', () => {
        assert.equal(applyPromptFilters('homes in a good school district', {}).schoolRating, 6);
    });
    it('overwrites NLP junk (0 / empty / letter) so the filter reaches search', () => {
        assert.equal(applyPromptFilters('A-rated schools', { schoolRating: 0 }).schoolRating, 8);
        assert.equal(applyPromptFilters('A-rated schools', { schoolRating: '' }).schoolRating, 8);
        assert.equal(applyPromptFilters('A-rated schools', { schoolRating: 'A' }).schoolRating, 8);
    });
    it('keeps a valid NLP schoolRating', () => {
        assert.equal(applyPromptFilters('A-rated schools', { schoolRating: 9 }).schoolRating, 9);
    });
    it('does not claim schools when schoolRating is inactive junk', () => {
        assert.deepEqual(describeAppliedFilters({ schoolRating: '0' }), []);
    });
});
//# sourceMappingURL=aiAssistantPromptFilters.test.js.map