import assert from 'node:assert/strict';
import { buildRepeatViewActivity, dayKeyET, REPEAT_VIEW_THRESHOLD, thresholdReached, } from './repeatView.js';
// ─── Day bucketing (America/New_York) ──────────────────────────
// EDT (UTC-4): 2026-10-26 02:00 UTC is still 2026-10-25 22:00 in Florida.
assert.equal(dayKeyET(new Date('2026-10-26T02:00:00Z')), '2026-10-25');
// EDT: 04:30 UTC is 00:30 ET — the new day has started.
assert.equal(dayKeyET(new Date('2026-10-26T04:30:00Z')), '2026-10-26');
// EST (UTC-5, winter): 2026-01-15 04:00 UTC is 2026-01-14 23:00 ET.
assert.equal(dayKeyET(new Date('2026-01-15T04:00:00Z')), '2026-01-14');
// ─── Threshold: fire exactly once, at 3 ────────────────────────
assert.equal(thresholdReached(1), false);
assert.equal(thresholdReached(2), false);
assert.equal(thresholdReached(REPEAT_VIEW_THRESHOLD), true);
assert.equal(thresholdReached(4), false, 'no repeat note on the 4th view');
assert.equal(thresholdReached(17), false);
// ─── Activity shape (Ruuster viewsToday parity) ────────────────
const activity = buildRepeatViewActivity({
    email: 'lead@example.com',
    mlsNumber: 'FLS123456',
    viewsToday: 3,
    address: '12 Ocean Dr, Naples, FL',
    price: 845000,
});
// Tag + note only — no event (the visit itself already sent property_view).
assert.equal(activity.eventType, undefined);
assert.equal(activity.ruusterEvent, 'lead.repeat_view');
assert.deepEqual(activity.tags, ['Hot Lead: Repeat Viewer']);
assert.ok(activity.note?.subject.includes('Hot Lead: Repeat Viewer'));
assert.ok(activity.note?.subject.includes('12 Ocean Dr'));
assert.ok(activity.note?.body.includes('3 times today'));
assert.ok(activity.note?.body.includes('FLS123456'));
assert.ok(activity.note?.body.includes('$845,000'));
assert.equal(activity.property?.mlsNumber, 'FLS123456');
assert.equal(activity.property?.price, 845000);
assert.ok(activity.property?.url?.endsWith('/listing/FLS123456'));
assert.equal(activity.metadata?.['viewsToday'], 3);
// Falls back to MLS# when no address is available
const sparse = buildRepeatViewActivity({
    email: 'lead@example.com',
    mlsNumber: 'X9',
    viewsToday: 3,
});
assert.ok(sparse.note?.subject.includes('MLS# X9'));
console.log('repeatView.test.ts: all assertions passed');
//# sourceMappingURL=repeatView.test.js.map