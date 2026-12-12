import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { projectListingToFields, projectSearchResultToFields, } from './listingFieldProjection.js';
describe('listingFieldProjection (SEO-08)', () => {
    const listing = {
        mlsNumber: 'X1',
        history: [{ listPrice: 1 }],
        details: { numBedrooms: 3, description: 'long copy' },
        address: { city: 'Boca Raton', streetName: 'Main' },
        images: ['a', 'b', 'c', 'd'],
        office: { name: 'Broker' },
    };
    it('drops history and unrequested details when fields is set', () => {
        const out = projectListingToFields(listing, 'mlsNumber,details.numBedrooms,address,images[2]');
        assert.equal(out['mlsNumber'], 'X1');
        assert.deepEqual(out['details'], { numBedrooms: 3 });
        assert.equal(out['details'].description, undefined);
        assert.equal(out['history'], undefined);
        assert.equal(out['office'], undefined);
        assert.deepEqual(out['images'], ['a', 'b']);
    });
    it('returns the full listing when fields is empty', () => {
        assert.equal(projectListingToFields(listing, ''), listing);
        assert.equal(projectListingToFields(listing, null), listing);
    });
    it('projects every listing in a search result', () => {
        const result = projectSearchResultToFields({ count: 1, listings: [listing, { ...listing, mlsNumber: 'X2' }] }, 'mlsNumber');
        assert.equal(result.count, 1);
        assert.deepEqual(result.listings, [{ mlsNumber: 'X1' }, { mlsNumber: 'X2' }]);
    });
});
//# sourceMappingURL=listingFieldProjection.test.js.map