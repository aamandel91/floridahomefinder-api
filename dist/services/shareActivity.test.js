import assert from 'node:assert/strict';
import { buildShareActivity, isShareMethod, } from './shareActivity.js';
// ─── Method validation ─────────────────────────────────────────
assert.equal(isShareMethod('share_sheet'), true);
assert.equal(isShareMethod('copy_link'), true);
assert.equal(isShareMethod('email'), false);
assert.equal(isShareMethod(''), false);
assert.equal(isShareMethod(undefined), false);
assert.equal(isShareMethod(42), false);
// ─── Activity shape (Ruuster lead.share parity) ────────────────
const activity = buildShareActivity({
    email: 'lead@example.com',
    mlsNumber: 'FLS123456',
    method: 'share_sheet',
    address: '12 Ocean Dr, Naples, FL',
    price: 845000,
});
assert.equal(activity.eventType, 'share');
assert.equal(activity.ruusterEvent, 'lead.share');
assert.equal(activity.property?.mlsNumber, 'FLS123456');
assert.equal(activity.property?.address, '12 Ocean Dr, Naples, FL');
assert.equal(activity.property?.price, 845000);
assert.ok(activity.property?.url?.endsWith('/listing/FLS123456'));
assert.equal(activity.metadata?.['method'], 'share_sheet');
// Event only — no tag/task/note for shares.
assert.equal(activity.tags, undefined);
assert.equal(activity.task, undefined);
assert.equal(activity.note, undefined);
// Sparse input (address/price unknown)
const sparse = buildShareActivity({
    email: 'lead@example.com',
    mlsNumber: 'X9',
    method: 'copy_link',
});
assert.equal(sparse.property?.mlsNumber, 'X9');
assert.equal(sparse.property?.address, undefined);
assert.equal(sparse.metadata?.['method'], 'copy_link');
console.log('shareActivity.test.ts: all assertions passed');
//# sourceMappingURL=shareActivity.test.js.map