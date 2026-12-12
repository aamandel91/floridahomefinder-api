import assert from 'node:assert/strict';
import test from 'node:test';
import { countyIsSelected, normaliseCountyName } from './countyName.js';
test('treats St. Lucie and St Lucie as the same county', () => {
    assert.equal(normaliseCountyName('St. Lucie'), normaliseCountyName('St Lucie'));
    assert.equal(countyIsSelected('St. Lucie', ['Miami-Dade', 'St Lucie']), true);
    assert.equal(countyIsSelected('St. Lucie', ['Miami-Dade', 'Broward']), false);
});
test('keeps every county when nothing is selected', () => {
    assert.equal(countyIsSelected('St. Lucie', []), true);
});
//# sourceMappingURL=countyName.test.js.map