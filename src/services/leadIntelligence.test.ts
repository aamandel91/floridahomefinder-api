import './reverseProspecting.env.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  countBy,
  daysSince,
  isEngaged,
  lastContactAt,
  needsCall,
  normalizeCriteria,
  type WhoToCallLead,
} from './whoToCall.js'
import {
  isAllowedWebhookUrl,
  kindForActivity,
  kindForForm,
  nextRetryAt,
  RETRY_DELAYS_MS,
  signBody,
  verifySignature,
} from './leadEvents.js'
import { CrmChangeError, describeChange, validateChange } from './crmChanges.js'
import { baseMessageId, reportRange, toStoredEvent } from './trafficEmailReport.js'
import { isAgentEmail, isOutboundText } from './suresend.js'

// ── Who to call ──────────────────────────────────────────────────────────────

const e = (views: number, listings: number, favorites = 0, savedSearches = 0) => ({ views, listings, favorites, savedSearches })

test('viewed = any view, favorite or saved search; meaningful needs 3 homes, a favorite or a saved search', () => {
  assert.equal(isEngaged(e(1, 1), 'viewed'), true)
  assert.equal(isEngaged(e(0, 0), 'viewed'), false)
  assert.equal(isEngaged(e(9, 2), 'meaningful'), false)
  assert.equal(isEngaged(e(3, 3), 'meaningful'), true)
  assert.equal(isEngaged(e(0, 0, 1), 'meaningful'), true)
  assert.equal(isEngaged(e(0, 0, 0, 1), 'meaningful'), true)
})

test('the contact rule decides which touches count', () => {
  const h = {
    lastCall: { at: '2026-10-01T12:00:00Z' },
    lastText: { at: '2026-11-01T12:00:00Z' },
    lastEmail: { at: '2026-12-01T12:00:00Z' },
  }
  assert.equal(lastContactAt(h, 'call'), '2026-10-01T12:00:00.000Z')
  assert.equal(lastContactAt(h, 'call_or_text'), '2026-11-01T12:00:00.000Z')
  assert.equal(lastContactAt(h, 'any'), '2026-12-01T12:00:00.000Z')
  assert.equal(lastContactAt({}, 'any'), undefined)
})

test('never reached, or quiet for quietDays or more, needs a call', () => {
  const now = new Date('2026-12-17T12:00:00Z')
  assert.equal(daysSince(undefined, now), null)
  assert.equal(daysSince('2026-12-07T12:00:00Z', now), 10)
  assert.equal(needsCall(null, 30), true)
  assert.equal(needsCall(29, 30), false)
  assert.equal(needsCall(30, 30), true)
})

test('criteria are clamped and default safely', () => {
  assert.deepEqual(normalizeCriteria({}), { engagement: 'viewed', contact: 'any', activeDays: 14, quietDays: 30, maxLeads: 150 })
  const c = normalizeCriteria({ engagement: 'meaningful', contact: 'call', activeDays: '0', quietDays: 9999, maxLeads: 'x' })
  assert.deepEqual(c, { engagement: 'meaningful', contact: 'call', activeDays: 1, quietDays: 365, maxLeads: 150 })
})

test('counts by pond put unassigned rows under the empty label, biggest first', () => {
  const lead = (pond?: string) => ({ pond }) as WhoToCallLead
  assert.deepEqual(countBy([lead('A'), lead(), lead('A')], (l) => l.pond, 'No pond'), [
    { name: 'A', leads: 2 },
    { name: 'No pond', leads: 1 },
  ])
})

test('incoming texts and emails from the lead are not contact', () => {
  assert.equal(isOutboundText({ isIncoming: true }), false)
  assert.equal(isOutboundText({ direction: 'inbound' }), false)
  assert.equal(isOutboundText({ direction: 'outbound' }), true)
  assert.equal(isAgentEmail({ fromEmail: 'Lead@x.com', sentAt: 'x' }, ['lead@x.com']), false)
  assert.equal(isAgentEmail({ fromEmail: 'agent@team.com', sentAt: 'x' }, ['lead@x.com']), true)
  assert.equal(isAgentEmail({ dispatched: false }, []), false)
})

// ── CRM changes ──────────────────────────────────────────────────────────────

test('a change needs a valid action, people and its fields', () => {
  assert.throws(() => validateChange({ action: 'delete' as never, personIds: ['a'] }), CrmChangeError)
  assert.throws(() => validateChange({ action: 'add_tag', personIds: [] }), CrmChangeError)
  assert.throws(() => validateChange({ action: 'add_tag', personIds: ['a'] }), CrmChangeError)
  assert.throws(() => validateChange({ action: 'note', personIds: ['a'], title: 'x' }), CrmChangeError)
  const ok = validateChange({ action: 'add_tag', personIds: ['a', 'a', 'b'], tag: ' Hot ' })
  assert.deepEqual(ok, { action: 'add_tag', personIds: ['a', 'b'], tag: 'Hot' })
  assert.equal(describeChange(ok, 2), 'Add the tag "Hot" to 2 people')
})

// ── Lead events + webhooks ───────────────────────────────────────────────────

test('webhook signatures verify, and a changed body or old timestamp fails', () => {
  const body = '{"id":"evt_1"}'
  const header = signBody('whsec_x', body, 1_800_000_000)
  assert.equal(verifySignature('whsec_x', body, header, 1_800_000_100), true)
  assert.equal(verifySignature('whsec_x', body + ' ', header, 1_800_000_100), false)
  assert.equal(verifySignature('whsec_y', body, header, 1_800_000_100), false)
  assert.equal(verifySignature('whsec_x', body, header, 1_800_001_000), false)
})

test('webhook URLs must be public https', () => {
  assert.equal(isAllowedWebhookUrl('https://hooks.zapier.com/hooks/catch/1/abc'), true)
  for (const bad of ['http://example.com', 'https://localhost/x', 'https://10.0.0.5/x', 'https://192.168.1.1', 'https://172.20.1.1', 'https://user:pw@example.com', 'https://[::1]/', 'nope']) {
    assert.equal(isAllowedWebhookUrl(bad), false, bad)
  }
})

test('retries back off, then stop', () => {
  const now = new Date(0)
  assert.equal(nextRetryAt(1, now)?.getTime(), 60_000)
  assert.equal(nextRetryAt(RETRY_DELAYS_MS.length, now)?.getTime(), RETRY_DELAYS_MS.at(-1))
  assert.equal(nextRetryAt(RETRY_DELAYS_MS.length + 1, now), null)
})

test('site activity and forms map to Ruuster-style lead event kinds', () => {
  assert.equal(kindForActivity('lead.favorite'), 'lead.favorite')
  assert.equal(kindForActivity('lead.alert_auto_unsubscribed'), 'lead.email_status_changed')
  assert.equal(kindForActivity('seller_signals'), null)
  assert.equal(kindForForm('registration'), 'lead.created')
  assert.equal(kindForForm('tour_request'), 'lead.tour_request')
  assert.equal(kindForForm('estimate'), 'lead.home_value_request')
  assert.equal(kindForForm('notification'), null)
  assert.equal(kindForForm('contact_request'), 'lead.contact_agent')
})

// ── Traffic + email report ───────────────────────────────────────────────────

test('SendGrid open events keep the machine-open flag; unknown events are skipped', () => {
  const open = toStoredEvent({ event: 'open', email: 'A@x.com', sg_message_id: 'abc.filter1', sg_event_id: 'e1', timestamp: 1_800_000_000, sg_machine_open: true })
  assert.deepEqual(open, { eventId: 'e1', event: 'open', email: 'a@x.com', messageId: 'abc', machineOpen: true, at: new Date(1_800_000_000_000) })
  assert.equal(toStoredEvent({ event: 'group_resubscribe', email: 'a@x.com' }), null)
  assert.equal(toStoredEvent({ event: 'open' }), null)
  assert.equal(baseMessageId('xyz.recvd-1'), 'xyz')
})

test('report range defaults to the last 7 Eastern days and rejects backwards ranges', () => {
  const r = reportRange(undefined, undefined, new Date('2026-12-17T15:00:00Z'))
  assert.equal(r.fromDay, '2026-12-10')
  assert.equal(r.toDay, '2026-12-17')
  assert.equal(r.from.toISOString(), '2026-12-10T05:00:00.000Z')
  assert.throws(() => reportRange('2026-12-10', '2026-12-01'))
})

test('a webhook is paused only after a full day without a successful delivery', async () => {
  const { shouldAutoDisable } = await import('./leadEvents.js')
  const now = new Date('2026-12-17T12:00:00Z')
  assert.equal(shouldAutoDisable(new Date('2026-12-16T13:00:00Z'), now), false)
  assert.equal(shouldAutoDisable(new Date('2026-12-16T11:00:00Z'), now), true)
})
