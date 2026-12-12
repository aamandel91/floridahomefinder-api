import { test } from 'node:test'
import assert from 'node:assert/strict'
import { personHasEmail, phonesForUpdate, readPersonPhones } from './suresendPersonMatch.js'

test('personHasEmail requires an exact (case-insensitive) match', () => {
  const row = { emails: [{ value: 'BoJo@Gmail.com', isPrimary: true }] }
  assert.equal(personHasEmail(row, 'bojo@gmail.com'), true)
  assert.equal(personHasEmail(row, 'jo@gmail.com'), false)
  assert.equal(personHasEmail({ email: 'a@b.com' }, 'A@B.com'), true)
  assert.equal(personHasEmail({}, 'a@b.com'), false)
  // Other shapes seen from SureSend: { email } entries and email_addresses.
  assert.equal(personHasEmail({ emails: [{ email: 'a@b.com' }] }, 'a@b.com'), true)
  assert.equal(personHasEmail({ email_addresses: [{ email: 'a@b.com' }] }, 'a@b.com'), true)
})

test('phonesForUpdate keeps existing phones and adds the new one', () => {
  const existing = readPersonPhones({
    phones: [{ value: '+15615551234', type: 'home', isPrimary: true }],
  })
  assert.deepEqual(phonesForUpdate(existing, '954-555-0000'), [
    { value: '+15615551234', type: 'home', isPrimary: true },
    { value: '954-555-0000', type: 'mobile' },
  ])
})

test('phonesForUpdate sends nothing when the number is already on file', () => {
  const existing = readPersonPhones({ phones: [{ value: '+1 (561) 555-1234' }] })
  assert.equal(phonesForUpdate(existing, '5615551234'), undefined)
  assert.equal(phonesForUpdate(existing, undefined), undefined)
})

test('phonesForUpdate marks the first phone primary when none is', () => {
  assert.deepEqual(phonesForUpdate([], '5615551234'), [
    { value: '5615551234', type: 'mobile', isPrimary: true },
  ])
})
