import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  applyHouseholdChoices,
  cleanCcEmails,
  extraCopyRecipients,
  hasInvalidCc,
  MAX_CC_EMAILS,
} from './alertCopies.js'

test('cleanCcEmails splits, lower-cases, drops bad and duplicate addresses', () => {
  assert.deepEqual(cleanCcEmails('A@x.com, b@y.com;  a@x.com nope c@z.org'), [
    'a@x.com',
    'b@y.com',
    'c@z.org',
  ])
  assert.deepEqual(cleanCcEmails(['Mom@Home.com']), ['mom@home.com'])
  assert.deepEqual(cleanCcEmails(undefined), [])
})

test('cleanCcEmails keeps at most 10', () => {
  const many = Array.from({ length: 14 }, (_, i) => `p${i}@x.com`).join(',')
  assert.equal(cleanCcEmails(many).length, MAX_CC_EMAILS)
})

test('hasInvalidCc flags a typo', () => {
  assert.equal(hasInvalidCc('a@x.com, bob'), true)
  assert.equal(hasInvalidCc('a@x.com, b@y.com'), false)
  assert.equal(hasInvalidCc(''), false)
})

test('extraCopyRecipients: agent first, skips lead, stopped and already-copied', () => {
  const out = extraCopyRecipients({
    leadEmail: 'Lead@x.com',
    ccEmails: ['lead@x.com', 'spouse@x.com', 'stopped@x.com', 'mom@x.com'],
    agentCopyEmail: 'Agent@team.com',
    stoppedEmails: ['stopped@x.com'],
    alreadyCopied: ['spouse@x.com'],
  })
  assert.deepEqual(out, [
    { email: 'agent@team.com', role: 'agent' },
    { email: 'mom@x.com', role: 'cc' },
  ])
})

test('extraCopyRecipients: agent who is also CC gets one copy', () => {
  const out = extraCopyRecipients({
    leadEmail: 'lead@x.com',
    ccEmails: ['agent@team.com'],
    agentCopyEmail: 'agent@team.com',
  })
  assert.deepEqual(out, [{ email: 'agent@team.com', role: 'agent' }])
})

test('applyHouseholdChoices: unchecked stops copies, checked turns them back on', () => {
  assert.deepEqual(
    applyHouseholdChoices(['old@x.com', 'Spouse@x.com'], {
      'spouse@x.com': true,
      'Partner@X.com': false,
      'bad-email': false,
      'skip@x.com': 'no',
    }),
    ['old@x.com', 'partner@x.com'],
  )
  assert.deepEqual(applyHouseholdChoices(undefined, undefined), [])
  assert.deepEqual(applyHouseholdChoices(['a@x.com'], ['a@x.com']), ['a@x.com'])
})
