import { test } from 'node:test'
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import {
  ALERTS_BOUNCED_TAG,
  ALERTS_SPAM_REPORT_TAG,
  ALERTS_UNSUBSCRIBED_TAG,
  SAVED_SEARCH_TAG,
  bouncedTagActivity,
  savedSearchTagActivity,
  unsubscribedTagActivity,
  bounceReason,
  isSpamReport,
  spamReportTagActivity,
  verifySendgridSignature,
} from './alertTagRules.js'


test('alert tag activities carry the Ruuster-parity tags', () => {
  assert.deepEqual(savedSearchTagActivity('a@b.com', 'Boca condos').tags, [SAVED_SEARCH_TAG])
  assert.deepEqual(unsubscribedTagActivity('a@b.com').tags, [ALERTS_UNSUBSCRIBED_TAG])
  const bounced = bouncedTagActivity('a@b.com', '550 no such user')
  assert.deepEqual(bounced.tags, [ALERTS_BOUNCED_TAG])
  assert.match(bounced.note!.body, /550 no such user/)
})

test('only hard bounces stop alerts', () => {
  assert.equal(bounceReason({ event: 'bounce', reason: '550 no such user' }), '550 no such user')
  assert.equal(bounceReason({ event: 'bounce', type: 'blocked', reason: 'spam block' }), null)
  assert.equal(bounceReason({ event: 'dropped', reason: 'Bounced Address' }), 'Bounced Address')
  assert.equal(bounceReason({ event: 'dropped', reason: 'Unsubscribed Address' }), null)
  assert.equal(bounceReason({ event: 'delivered' }), null)
})

test('spam reports stop emails and are tagged on their own', () => {
  assert.equal(isSpamReport({ event: 'spamreport', email: 'a@b.com' }), true)
  assert.equal(isSpamReport({ event: 'dropped', reason: 'Spam Reporting Address' }), true)
  assert.equal(isSpamReport({ event: 'dropped', reason: 'Bounced Address' }), false)
  assert.equal(isSpamReport({ event: 'open' }), false)
  assert.equal(bounceReason({ event: 'spamreport' }), null)
  assert.deepEqual(spamReportTagActivity('a@b.com').tags, [ALERTS_SPAM_REPORT_TAG])
})

test('SendGrid signature check accepts a real signature and rejects tampering', () => {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' })
  const pub = publicKey.export({ format: 'der', type: 'spki' }).toString('base64')
  const body = Buffer.from('[{"email":"a@b.com","event":"bounce"}]')
  const ts = '1700000000'
  const sig = crypto.createSign('sha256').update(ts).update(body).sign(privateKey).toString('base64')
  assert.equal(verifySendgridSignature(pub, body, sig, ts), true)
  assert.equal(verifySendgridSignature(pub, Buffer.from('[]'), sig, ts), false)
  assert.equal(verifySendgridSignature('not-a-key', body, sig, ts), false)
})
