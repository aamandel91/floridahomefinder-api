import assert from 'node:assert/strict'
import { test } from 'node:test'

import { alertTier, isEmailDue, latestDate, stageHold } from './alertPacing.js'
import { describeCriteria } from './savedSearchSummary.js'

const now = new Date('2026-12-13T12:00:00Z')
const daysAgo = (d: number) => new Date(now.getTime() - d * 86_400_000)

// ─── Tier steps down with inactivity, never below quarterly ────
assert.deepEqual(alertTier(daysAgo(2), now), { tier: 'daily', intervalDays: 1 })
assert.deepEqual(alertTier(daysAgo(29), now), { tier: 'daily', intervalDays: 1 })
assert.deepEqual(alertTier(daysAgo(31), now), { tier: 'weekly', intervalDays: 7 })
assert.deepEqual(alertTier(daysAgo(120), now), { tier: 'biweekly', intervalDays: 14 })
assert.deepEqual(alertTier(daysAgo(200), now), { tier: 'monthly', intervalDays: 30 })
assert.deepEqual(alertTier(daysAgo(900), now), { tier: 'quarterly', intervalDays: 90 })
assert.deepEqual(alertTier(undefined, now), { tier: 'daily', intervalDays: 1 })

// ─── Due check ──────────────────────────────────────────────────
assert.equal(isEmailDue(daysAgo(1), 1, now), true)
assert.equal(isEmailDue(undefined, 90, now), true)
assert.equal(isEmailDue(daysAgo(3), 7, now), false)
assert.equal(isEmailDue(daysAgo(7), 7, now), true)
// 12-hour grace: a run a few hours earlier than last week's still sends.
assert.equal(isEmailDue(new Date(now.getTime() - (7 * 86_400_000 - 3 * 3_600_000)), 7, now), true)

assert.equal(latestDate(undefined, daysAgo(5), daysAgo(1), null)?.getTime(), daysAgo(1).getTime())
assert.equal(latestDate(), undefined)

// ─── Stage holds ────────────────────────────────────────────────
assert.equal(stageHold('Under Contract (7 Days)')?.kind, 'under_contract')
assert.equal(stageHold('Pending')?.kind, 'under_contract')
assert.equal(stageHold('Closed (No Follow Up)')?.kind, 'stopped')
assert.equal(stageHold('Trash')?.kind, 'stopped')
assert.equal(stageHold('Do Not Contact')?.kind, 'stopped')
assert.equal(stageHold('Active Client'), null)
assert.equal(stageHold('Lead'), null)
assert.equal(stageHold(undefined), null)

// ─── Criteria summary ───────────────────────────────────────────
assert.equal(
  describeCriteria({
    minBeds: 3,
    style: ['Single Family Residence'],
    city: ['Boca Raton'],
    minPrice: 600000,
    maxPrice: 900000,
    waterfront: 'Y',
  }),
  '3+ bed single family homes in Boca Raton from $600,000 to $900,000, waterfront',
)
assert.equal(describeCriteria({ city: ['Delray Beach', 'Boynton Beach'] }), 'Homes in Delray Beach and Boynton Beach')
assert.equal(describeCriteria({ listingType: 'condo', maxPrice: 400000 }), 'Condos up to $400,000')
assert.equal(describeCriteria({ listingStatus: 'rent', city: 'Weston' }), 'Homes for rent in Weston')

console.log('alertPacing tests passed')

test('chosen frequency is a floor; engagement only slows it further', async () => {
  const { alertPace } = await import('./alertPacing.js')
  const now = new Date('2026-12-13T12:00:00Z')
  assert.deepEqual(alertPace('weekly', now, now), { tier: 'weekly', intervalDays: 7 })
  assert.deepEqual(alertPace('daily', now, now), { tier: 'daily', intervalDays: 1 })
  const quiet = new Date(now.getTime() - 200 * 86400000)
  assert.deepEqual(alertPace('weekly', quiet, now), { tier: 'monthly', intervalDays: 30 })
  assert.deepEqual(alertPace('monthly', now, now), { tier: 'monthly', intervalDays: 30 })
})
