import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { clubSaleRepliersClasses, isClubHomeListing, } from './clubHomeInventory.js';
describe('isClubHomeListing', () => {
    it('allows only ResidentialProperty and CondoProperty', () => {
        assert.equal(isClubHomeListing({ type: 'Sale', class: 'ResidentialProperty' }), true);
        assert.equal(isClubHomeListing({ type: 'Sale', class: 'CondoProperty' }), true);
        assert.equal(isClubHomeListing({ type: 'Sale', class: 'CommercialProperty' }), false);
        assert.equal(isClubHomeListing({ type: 'Lease', class: 'CondoProperty' }), true);
    });
});
describe('clubSaleRepliersClasses', () => {
    it('defaults to residential and condo', () => {
        assert.deepEqual(clubSaleRepliersClasses({ listingStatus: 'active' }), [
            'residential',
            'condo',
        ]);
    });
});
//# sourceMappingURL=clubResidentialListing.test.js.map