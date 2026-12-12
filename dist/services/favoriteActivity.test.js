import assert from 'node:assert/strict';
import { buildFavoriteActivity } from './favoriteActivity.js';
// ─── Activity shape (Ruuster lead.favorite parity) ─────────────
const activity = buildFavoriteActivity({
    email: 'lead@example.com',
    mlsNumber: 'FLS123456',
    address: '12 Ocean Dr, Naples, FL',
    price: 845000,
});
assert.equal(activity.eventType, 'saved_property');
assert.equal(activity.ruusterEvent, 'lead.favorite');
assert.deepEqual(activity.tags, ['Website Saved Property']);
assert.equal(activity.email, 'lead@example.com');
// Every event carries MLS, address, price and listing URL
assert.equal(activity.property?.mlsNumber, 'FLS123456');
assert.equal(activity.property?.address, '12 Ocean Dr, Naples, FL');
assert.equal(activity.property?.price, 845000);
assert.ok(activity.property?.url?.endsWith('/listing/FLS123456'), `listing URL points at the listing, got: ${activity.property?.url}`);
assert.ok(activity.property?.url?.startsWith('http'), 'absolute listing URL');
assert.equal(activity.metadata?.['source'], 'website_favorite');
// Sparse payloads (card heart sends less) still produce a valid activity
const sparse = buildFavoriteActivity({ email: 'lead@example.com', mlsNumber: 'X1' });
assert.equal(sparse.property?.mlsNumber, 'X1');
assert.equal(sparse.property?.address, undefined);
assert.equal(sparse.property?.price, undefined);
assert.ok(sparse.property?.url?.endsWith('/listing/X1'));
console.log('favoriteActivity.test.ts: all assertions passed');
//# sourceMappingURL=favoriteActivity.test.js.map