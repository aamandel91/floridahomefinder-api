import assert from 'node:assert/strict';
import test from 'node:test';
import { FLORIDA_COUNTIES, normalizeCounty, toCanonicalFloridaCounty, } from './floridaCounties.js';
test('Florida has exactly 67 counties', () => {
    assert.equal(FLORIDA_COUNTIES.length, 67);
});
test('normalizeCounty unifies St. Lucie spellings', () => {
    assert.equal(normalizeCounty('St. Lucie'), normalizeCounty('St Lucie'));
    assert.equal(normalizeCounty('Saint Lucie'), normalizeCounty('St. Lucie'));
    assert.equal(normalizeCounty('St. Lucie County'), normalizeCounty('St. Lucie'));
});
test('toCanonicalFloridaCounty maps variants to St. Lucie', () => {
    assert.equal(toCanonicalFloridaCounty('St Lucie'), 'St. Lucie');
    assert.equal(toCanonicalFloridaCounty('Saint Lucie County'), 'St. Lucie');
    assert.equal(toCanonicalFloridaCounty('Miami Dade'), 'Miami-Dade');
    assert.equal(toCanonicalFloridaCounty('Orange County CA'), null);
});
//# sourceMappingURL=floridaCounties.test.js.map