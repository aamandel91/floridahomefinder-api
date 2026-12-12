import assert from 'node:assert/strict';
import { buildReturnVisitActivity, RETURN_VISIT_WINDOW_MS, returnVisitDue, } from './returnVisit.js';
// ─── 24h window ────────────────────────────────────────────────
const now = new Date('2026-10-26T15:00:00Z');
assert.equal(returnVisitDue(null, now), true, 'never fired -> due');
assert.equal(returnVisitDue(undefined, now), true, 'missing field -> due');
assert.equal(returnVisitDue(new Date('2026-10-26T14:00:00Z'), now), false, '1h ago -> suppressed');
assert.equal(returnVisitDue(new Date('2026-10-25T15:01:00Z'), now), false, '23h59m ago -> suppressed');
assert.equal(returnVisitDue(new Date(now.getTime() - RETURN_VISIT_WINDOW_MS), now), true, 'exactly 24h ago -> due');
assert.equal(returnVisitDue(new Date('2026-10-20T15:00:00Z'), now), true, '6 days ago -> due');
// ─── Activity shape (Ruuster lead.login parity) ────────────────
const activity = buildReturnVisitActivity({
    email: 'Lead@Example.com',
    name: 'Jane Lead',
    provider: 'google',
});
assert.equal(activity.eventType, 'login');
assert.equal(activity.ruusterEvent, 'lead.login');
assert.deepEqual(activity.tags, ['Website Return Visit']);
assert.equal(activity.task?.type, 'call');
assert.ok(activity.task?.name.includes('Jane Lead'), 'task names the lead for the assigned agent');
assert.ok(activity.task?.dueDateTime && activity.task.dueDateTime > now.toISOString(), 'task due in the future');
assert.equal(activity.metadata?.['provider'], 'google');
assert.equal(activity.metadata?.['source'], 'site_login');
// Name falls back to email when the lead has no name on file
const fallback = buildReturnVisitActivity({
    email: 'noname@example.com',
    provider: 'magic-link',
});
assert.ok(fallback.task?.name.includes('noname@example.com'));
// Task due time is 9am on a business day
const due = new Date(activity.task.dueDateTime);
assert.ok(due.getDay() >= 1 && due.getDay() <= 5, 'due on a weekday');
assert.equal(due.getHours(), 9, 'due at 9am');
console.log('returnVisit.test.ts: all assertions passed');
//# sourceMappingURL=returnVisit.test.js.map