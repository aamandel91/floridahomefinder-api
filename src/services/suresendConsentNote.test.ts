import { test } from 'node:test'
import assert from 'node:assert/strict'

import { consentNoteBody } from './suresendConsentNote.js'

test('consent note leads with a short record and keeps the exact text', () => {
  const body = consentNoteBody(
    { consentText: 'By registering you consent...', consentPolicyDate: 'December 14, 2026', phone: '(954) 610-0563' },
    'FloridaHomeFinder.com',
    new Date('2026-12-15T01:21:00Z'),
  )
  const lines = body.split('\n')
  assert.equal(lines[0], 'Agreed to calls, texts and emails on the FloridaHomeFinder.com sign-up form, Dec 14, 2026, 8:21 PM ET.')
  assert.equal(lines[1], 'Phone given: (954) 610-0563')
  assert.equal(lines[2], 'Consent text dated: December 14, 2026')
  assert.ok(body.endsWith('Exact text they agreed to:\nBy registering you consent...'))
})
