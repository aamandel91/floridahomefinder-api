import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { rejectEmbeddedImagesInPatch } from './ctaSettingsNormalize.js';
import { isEmbeddedDataImageUrl as isData } from './ctaImageStorage.js';
describe('ctaSettingsNormalize', () => {
    it('detects embedded data URLs', () => {
        assert.equal(isData('data:image/png;base64,abc'), true);
        assert.equal(isData('https://cdn.example/logo.png'), false);
        assert.equal(isData('/images/logo.png'), false);
    });
    it('rejects patch bodies that still embed images', () => {
        assert.match(rejectEmbeddedImagesInPatch({
            mortgagePartner: { logoUrl: 'data:image/png;base64,x' },
        }) ?? '', /mortgagePartner/);
        assert.equal(rejectEmbeddedImagesInPatch({
            mortgagePartner: { logoUrl: 'https://cdn/x.png' },
        }), null);
    });
});
//# sourceMappingURL=ctaSettingsNormalize.test.js.map