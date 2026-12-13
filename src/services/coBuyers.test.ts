/**
 * Run: node --import tsx/esm --test src/services/coBuyers.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
  MAX_NOTE_LENGTH,
  alertCopyRecipients,
  buildCoBuyerLinkedActivity,
  displayFirstName,
  isInviteToken,
  newInviteToken,
  sanitizeNote,
} from './coBuyers.js'

describe('co-buyer helpers', () => {
  it('makes url-safe invite tokens the validator accepts', () => {
    const token = newInviteToken()
    assert.equal(isInviteToken(token), true)
    assert.notEqual(newInviteToken(), token)
    assert.equal(isInviteToken('short'), false)
    assert.equal(isInviteToken('../../etc/passwd/aaaaaaaaaaaaa'), false)
    assert.equal(isInviteToken({ $ne: null }), false)
  })

  it('cleans notes', () => {
    assert.equal(sanitizeNote('  great yard \u0007 '), 'great yard')
    assert.equal(sanitizeNote(''), '')
    assert.equal(sanitizeNote(42), null)
    assert.equal(sanitizeNote('x'.repeat(900))?.length, MAX_NOTE_LENGTH)
  })

  it('shows a first name, never an email', () => {
    assert.equal(displayFirstName('Alex Smith'), 'Alex')
    assert.equal(displayFirstName(''), 'Your co-buyer')
    assert.equal(displayFirstName(undefined), 'Your co-buyer')
  })

  it('builds the CRM activity for the linked pair', () => {
    const a = buildCoBuyerLinkedActivity({ email: 'a@x.com', partnerName: 'Sam Lee', partnerEmail: 's@x.com' })
    assert.equal(a.email, 'a@x.com')
    assert.deepEqual(a.tags, ['Co-Buyer Linked'])
    assert.match(a.note!.body, /Sam Lee \(s@x\.com\)/)
  })
})

describe('alertCopyRecipients', () => {
  it('skips the lead, blanks, duplicates and stopped emails', () => {
    const out = alertCopyRecipients({
      leadEmail: 'Lead@x.com',
      coBuyers: [
        { email: 'lead@x.com' },
        { email: '' },
        { email: 'Pat@x.com', name: ' Pat ' },
        { email: 'pat@x.com' },
        { email: 'gone@x.com' },
      ],
      stoppedEmails: ['GONE@x.com'],
    })
    assert.deepEqual(out, [{ email: 'pat@x.com', name: 'Pat' }])
  })
})
