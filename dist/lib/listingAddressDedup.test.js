import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dedupeListingsByAddress } from './listingAddressDedup.js';
function listing(mlsNumber, address) {
    return { mlsNumber, address };
}
describe('dedupeListingsByAddress', () => {
    it('collapses the same property from different MLS boards', () => {
        const a = listing('A1', {
            streetNumber: '193',
            streetName: 'Spyglass',
            streetSuffix: 'Ct',
            zip: '33410',
        });
        const b = listing('B2', {
            streetNumber: '193',
            streetName: 'Spyglass',
            streetSuffix: 'Court',
            zip: '33410',
        });
        const result = dedupeListingsByAddress([a, b]);
        assert.deepEqual(result.map((l) => l.mlsNumber), ['A1']);
    });
    it('keeps distinct street numbers separate', () => {
        const a = listing('A1', {
            streetNumber: '360',
            streetName: 'Spyglass',
            streetSuffix: 'Way',
            zip: '33410',
        });
        const b = listing('B2', {
            streetNumber: '316',
            streetName: 'Spyglass',
            streetSuffix: 'Way',
            zip: '33410',
        });
        const result = dedupeListingsByAddress([a, b]);
        assert.deepEqual(result.map((l) => l.mlsNumber), ['A1', 'B2']);
    });
    it('keeps identical street numbers in different zips separate', () => {
        const a = listing('A1', {
            streetNumber: '193',
            streetName: 'Spyglass',
            streetSuffix: 'Ct',
            zip: '33410',
        });
        const b = listing('B2', {
            streetNumber: '193',
            streetName: 'Spyglass',
            streetSuffix: 'Ct',
            zip: '33411',
        });
        const result = dedupeListingsByAddress([a, b]);
        assert.deepEqual(result.map((l) => l.mlsNumber), ['A1', 'B2']);
    });
    it('treats unit numbers as part of the key by default', () => {
        const a = listing('A1', {
            streetNumber: '360',
            streetName: 'Spyglass',
            streetSuffix: 'Way',
            unitNumber: '101',
            zip: '33410',
        });
        const b = listing('B2', {
            streetNumber: '360',
            streetName: 'Spyglass',
            streetSuffix: 'Way',
            unitNumber: '202',
            zip: '33410',
        });
        const result = dedupeListingsByAddress([a, b]);
        assert.deepEqual(result.map((l) => l.mlsNumber), ['A1', 'B2']);
    });
    it('can ignore unit numbers when requested', () => {
        const a = listing('A1', {
            streetNumber: '360',
            streetName: 'Spyglass',
            streetSuffix: 'Way',
            unitNumber: '101',
            zip: '33410',
        });
        const b = listing('B2', {
            streetNumber: '360',
            streetName: 'Spyglass',
            streetSuffix: 'Way',
            unitNumber: '202',
            zip: '33410',
        });
        const result = dedupeListingsByAddress([a, b], { includeUnit: false });
        assert.deepEqual(result.map((l) => l.mlsNumber), ['A1']);
    });
    it('keeps listings without a usable address', () => {
        const a = listing('A1', {});
        const b = listing('B2', { streetNumber: '193', streetName: 'Spyglass', zip: '33410' });
        const result = dedupeListingsByAddress([a, b]);
        assert.deepEqual(result.map((l) => l.mlsNumber), ['A1', 'B2']);
    });
});
//# sourceMappingURL=listingAddressDedup.test.js.map