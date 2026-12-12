/**
 * Run: node --import tsx/esm --test src/lib/clubListingCorrections.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { correctedNeighborhoods, excludeZips, neighborhoodIsExcluded, } from './clubListingCorrections.js';
describe('correctedNeighborhoods', () => {
    it('adds Bocaire Golf Club spellings next to the stored country-club name', () => {
        const names = correctedNeighborhoods('bocaire-country-club', ['Bocaire Country Club']);
        assert.ok(names?.includes('Bocaire Country Club'));
        assert.ok(names?.includes('Bocaire Golf Club'));
        assert.ok(names?.includes('Bocaire Golf Club No 2'));
        assert.ok(names?.includes('Bocaire Golf Club No 7 Pud'));
    });
    it('fills Frenchman\'s Reserve when the stored list is empty', () => {
        const names = correctedNeighborhoods('frenchmans-reserve', []);
        assert.ok(names?.includes('Frenchmans Reserve'));
        assert.ok(names?.includes('Frenchmans Reserve Pcd A'));
        assert.ok(names?.includes('Frenchmans Reserve Pcd G'));
        assert.ok(names?.includes('Pod C'));
        assert.equal(names?.includes('Frenchmans Reserve Pcd C'), false);
    });
    it('gives PGA National a neighborhood scope instead of the whole city', () => {
        const names = correctedNeighborhoods('pga-national', undefined);
        assert.ok(names && names.length > 3);
        assert.ok(names?.some((name) => /pga/i.test(name)));
    });
    it('leaves an unrelated club unchanged', () => {
        assert.deepEqual(correctedNeighborhoods('boca-west-country-club', ['Boca West']), ['Boca West']);
        assert.equal(correctedNeighborhoods('boca-west-country-club', []), undefined);
    });
});
describe('excludeZips', () => {
    it('returns no zip cuts for clubs without a preset', () => {
        assert.deepEqual(excludeZips('the-polo-club'), []);
        assert.deepEqual(excludeZips('boca-west-country-club'), []);
    });
});
describe('neighborhoodIsExcluded', () => {
    it('drops Moores Landing from Admirals Cove', () => {
        assert.equal(neighborhoodIsExcluded('admirals-cove', 'Moores Landing'), true);
        assert.equal(neighborhoodIsExcluded('admirals-cove', 'Admirals Cove'), false);
    });
    it('drops condos the BallenIsles boundary pulls in', () => {
        assert.equal(neighborhoodIsExcluded('ballenisles-country-club', 'Tamberlane 5 Condo'), true);
        assert.equal(neighborhoodIsExcluded('ballenisles-country-club', 'Longwood 2 Condo'), true);
        assert.equal(neighborhoodIsExcluded('ballenisles-country-club', 'Palm Bay Club Condo'), true);
        assert.equal(neighborhoodIsExcluded('ballenisles-country-club', 'Woodland Lakes'), true);
        assert.equal(neighborhoodIsExcluded('ballenisles-country-club', 'The Palms at BallenIsles'), false);
    });
});
//# sourceMappingURL=clubListingCorrections.test.js.map