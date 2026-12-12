/**
 * Run: node --import tsx/esm --test src/lib/hasRichContent.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hasRichContent } from './hasRichContent.js';
describe('hasRichContent', () => {
    it('is false for empty club shell', () => {
        assert.equal(hasRichContent({ status: 'published' }), false);
    });
    it('is true for legacy description/image/guide', () => {
        assert.equal(hasRichContent({ description: 'Hello' }), true);
        assert.equal(hasRichContent({ imageUrl: 'https://x/y.jpg' }), true);
        assert.equal(hasRichContent({ guideContent: '<p>Guide</p>' }), true);
    });
    it('is true for new landing fields', () => {
        assert.equal(hasRichContent({ aiSummary: 'Quick answer' }), true);
        assert.equal(hasRichContent({ heroMedia: { url: 'https://x/v.mp4' } }), true);
        assert.equal(hasRichContent({ faqs: [{ question: 'Q', answer: 'A' }] }), true);
        assert.equal(hasRichContent({ documents: [{ id: '1' }] }), true);
        assert.equal(hasRichContent({ amenities: ['Golf'] }), true);
    });
});
//# sourceMappingURL=hasRichContent.test.js.map