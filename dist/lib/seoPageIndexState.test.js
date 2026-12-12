import assert from 'node:assert/strict';
import { test } from 'node:test';
import { computeSeoPageIndexState } from './seoPageIndexState.js';
test('indexes when count meets threshold', () => {
    const now = new Date('2026-06-01T12:00:00.000Z');
    const r = computeSeoPageIndexState(3, null, now);
    assert.equal(r.indexable, true);
    assert.equal(r.graceUntil, null);
});
test('noindexes when below threshold and never indexed', () => {
    const now = new Date('2026-06-01T12:00:00.000Z');
    const r = computeSeoPageIndexState(0, { indexable: false }, now);
    assert.equal(r.indexable, false);
    const thin = computeSeoPageIndexState(2, null, now);
    assert.equal(thin.indexable, false);
});
test('starts grace when a previously indexable page dips', () => {
    const now = new Date('2026-06-01T12:00:00.000Z');
    const r = computeSeoPageIndexState(0, { indexable: true }, now);
    assert.equal(r.indexable, true);
    assert.ok(r.graceUntil);
});
//# sourceMappingURL=seoPageIndexState.test.js.map