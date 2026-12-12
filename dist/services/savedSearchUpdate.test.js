import assert from 'node:assert/strict';
import { buildSavedSearchUpdateActivity, diffCriteria, } from './savedSearchUpdate.js';
// ─── diffCriteria: labelled, formatted, only real changes ──────
const oldFilters = {
    listingStatus: 'active',
    minPrice: 500000,
    maxPrice: 900000,
    minBeds: 3,
    city: ['Naples'],
};
const newFilters = {
    listingStatus: 'active',
    minPrice: 650000,
    maxPrice: 900000,
    minBeds: 4,
    minBaths: 2,
    city: ['Naples', 'Marco Island'],
    waterfront: true,
};
const changes = diffCriteria(oldFilters, newFilters);
const byField = Object.fromEntries(changes.map((c) => [c.field, c]));
// Unchanged fields are absent
assert.equal(byField['listingStatus'], undefined);
assert.equal(byField['maxPrice'], undefined);
// Changed fields with $ formatting
assert.equal(byField['minPrice'].from, '$500,000');
assert.equal(byField['minPrice'].to, '$650,000');
assert.equal(byField['minBeds'].from, '3');
assert.equal(byField['minBeds'].to, '4');
// Added fields show from "—"
assert.equal(byField['minBaths'].from, '—');
assert.equal(byField['minBaths'].to, '2');
assert.equal(byField['waterfront'].to, 'Yes');
// Arrays join
assert.equal(byField['city'].from, 'Naples');
assert.equal(byField['city'].to, 'Naples, Marco Island');
// Removed fields show to "—"
const removed = diffCriteria(newFilters, oldFilters);
const removedByField = Object.fromEntries(removed.map((c) => [c.field, c]));
assert.equal(removedByField['waterfront'].to, '—');
assert.equal(removedByField['minBaths'].to, '—');
// Identical criteria → no changes (event must not fire)
assert.equal(diffCriteria(oldFilters, { ...oldFilters }).length, 0);
// listingStatus human-readable
const rent = diffCriteria({ listingStatus: 'active' }, { listingStatus: 'rent' });
assert.equal(rent[0].from, 'For sale');
assert.equal(rent[0].to, 'For rent');
// ─── Activity shape ────────────────────────────────────────────
const activity = buildSavedSearchUpdateActivity({
    email: 'lead@example.com',
    searchName: 'Naples golf homes',
    searchId: '507f1f77bcf86cd799439011',
    changes,
    totalMatchCount: 42,
});
assert.equal(activity.eventType, 'saved_search_update');
assert.equal(activity.ruusterEvent, 'lead.saved_search_updated');
assert.equal(activity.note?.subject, 'Saved search updated: Naples golf homes');
assert.ok(activity.note?.body.includes('Min price: $500,000 → $650,000'));
assert.ok(activity.note?.body.includes('Min beds: 3 → 4'));
assert.ok(activity.note?.body.includes('Cities: Naples → Naples, Marco Island'));
assert.ok(activity.note?.body.includes('42 homes'));
// No tags/task/property — criteria events aren't tied to one listing.
assert.equal(activity.tags, undefined);
assert.equal(activity.task, undefined);
assert.equal(activity.property, undefined);
assert.equal(activity.metadata?.['searchId'], '507f1f77bcf86cd799439011');
assert.equal(activity.metadata?.['totalMatchCount'], 42);
// Changes survive a metadata round-trip as JSON
const parsed = JSON.parse(String(activity.metadata?.['changes']));
assert.equal(parsed.length, changes.length);
assert.equal(parsed[0].field, changes[0].field);
console.log('savedSearchUpdate.test.ts: all assertions passed');
//# sourceMappingURL=savedSearchUpdate.test.js.map