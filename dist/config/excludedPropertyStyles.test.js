import assert from 'node:assert/strict';
import test from 'node:test';
import { applyExcludedPropertyStyles, EXCLUDED_PROPERTY_STYLES, isExcludedPropertyStyle, scrubExcludedPropertyStyles, } from './excludedPropertyStyles.js';
test('lists Timeshare, Cabana, and Co-Ownership', () => {
    assert.deepEqual([...EXCLUDED_PROPERTY_STYLES], [
        'Timeshare',
        'Cabana',
        'Co-Ownership',
    ]);
});
test('detects excluded styles case-insensitively', () => {
    assert.equal(isExcludedPropertyStyle('Co-Ownership'), true);
    assert.equal(isExcludedPropertyStyle(['timeshare']), true);
    assert.equal(isExcludedPropertyStyle('Condominium'), false);
    assert.equal(isExcludedPropertyStyle(undefined), false);
});
test('injects not: exclusions and strips positive excluded styles', () => {
    const params = {
        style: ['Condominium', 'Co-Ownership'],
    };
    applyExcludedPropertyStyles(params);
    assert.deepEqual(params.style, [
        'Condominium',
        'not:Timeshare',
        'not:Cabana',
        'not:Co-Ownership',
    ]);
});
test('adds exclusions when style is unset', () => {
    const params = {};
    applyExcludedPropertyStyles(params);
    assert.deepEqual(params.style, [
        'not:Timeshare',
        'not:Cabana',
        'not:Co-Ownership',
    ]);
});
test('drops excluded style aggregate buckets and their listings', () => {
    const body = {
        count: 100,
        aggregates: {
            details: {
                style: {
                    Condominium: 70,
                    'Co-Ownership': 22,
                    Timeshare: 8,
                },
            },
        },
        listings: [
            { mlsNumber: 'A', details: { style: 'Condominium' } },
            { mlsNumber: 'B', details: { style: 'Co-Ownership' } },
        ],
    };
    scrubExcludedPropertyStyles(body);
    assert.deepEqual(body.aggregates.details.style, { Condominium: 70 });
    assert.equal(body.count, 100);
    assert.deepEqual(body.listings.map((listing) => listing.mlsNumber), ['A']);
});
//# sourceMappingURL=excludedPropertyStyles.test.js.map