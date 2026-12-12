import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { composeLivingGuideContent, splitLivingGuideContent } from './livingGuideBlocks.js';
describe('livingGuideBlocks', () => {
    it('composes and splits the three question H3 blocks', () => {
        const name = 'Woodfield Country Club';
        const html = composeLivingGuideContent({
            lifestyle: '<p>Quiet gated life.</p>',
            homes: '<p>Estates and villas.</p>',
            nearby: '<p>15 min to Mizner.</p>',
        }, name);
        assert.match(html, /What is it like to live in Woodfield Country Club\?/);
        assert.match(html, /What types of homes are in Woodfield\?/);
        assert.match(html, /Where is Woodfield and what is nearby\?/);
        const blocks = splitLivingGuideContent(html, name);
        assert.equal(blocks.lifestyle, '<p>Quiet gated life.</p>');
        assert.equal(blocks.homes, '<p>Estates and villas.</p>');
        assert.equal(blocks.nearby, '<p>15 min to Mizner.</p>');
    });
    it('puts legacy unsectioned HTML into lifestyle', () => {
        const blocks = splitLivingGuideContent('<p>Old guide</p>');
        assert.equal(blocks.lifestyle, '<p>Old guide</p>');
        assert.equal(blocks.homes, '');
        assert.equal(blocks.nearby, '');
    });
});
//# sourceMappingURL=livingGuideBlocks.test.js.map