import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { assertNoClubPlaceholders, findClubPlaceholderPaths, stringHasClubPlaceholder, } from './clubTemplatePlaceholder.js';
describe('clubTemplatePlaceholder', () => {
    it('detects bracket and literal placeholders', () => {
        assert.equal(stringHasClubPlaceholder('Established [Year]'), true);
        assert.equal(stringHasClubPlaceholder('$[X] monthly'), true);
        assert.equal(stringHasClubPlaceholder('Annual Dues Range'), true);
        assert.equal(stringHasClubPlaceholder('Guide Title - Example'), true);
        assert.equal(stringHasClubPlaceholder('$12,000–$18,000/yr'), false);
    });
    it('collects nested paths', () => {
        const paths = findClubPlaceholderPaths({
            duesRange: 'Annual Dues Range',
            keyFacts: { homesCount: '[N]' },
            faqs: [{ question: 'Real?', answer: 'Yes' }],
        });
        assert.deepEqual(paths.sort(), ['duesRange', 'keyFacts.homesCount'].sort());
    });
    it('throws with field paths for MCP patches', () => {
        assert.throws(() => assertNoClubPlaceholders({ guideContent: 'Guide Content (Markdown)' }), /guideContent/);
    });
});
//# sourceMappingURL=clubTemplatePlaceholder.test.js.map