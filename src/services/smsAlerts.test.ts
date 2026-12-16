import assert from 'node:assert/strict'
import { test } from 'node:test'

import { buildAgentText, buildAlertText, keywordAction, twilioSignature, verifyTwilioSignature, withinTextHours } from './smsAlerts.js'

test('texts only 8 AM to 8 PM Eastern, winter and summer', () => {
  assert.equal(withinTextHours(new Date('2026-12-14T12:59:00Z')), false) // 7:59 AM EST
  assert.equal(withinTextHours(new Date('2026-12-14T13:00:00Z')), true) // 8:00 AM EST
  assert.equal(withinTextHours(new Date('2026-12-15T00:59:00Z')), true) // 7:59 PM EST
  assert.equal(withinTextHours(new Date('2026-12-15T01:00:00Z')), false) // 8:00 PM EST
  assert.equal(withinTextHours(new Date('2026-07-04T12:00:00Z')), true) // 8:00 AM EDT
  assert.equal(withinTextHours(new Date('2026-07-04T11:59:00Z')), false)
})

test('alert text fits one segment and says how to stop', () => {
  const text = buildAlertText(
    { count: 3, searchName: 'Boca Raton 3 bed pool homes under 900k', searchId: 'a'.repeat(24) },
    'https://www.floridahomefinder.com/',
  )
  assert.match(text, /3 new homes for "Boca Raton 3 bed poo"/)
  assert.match(text, / floridahomefinder\.com\/account\/saved-searches\/a{24} /)
  assert.match(text, /Reply STOP to opt out$/)
  assert.ok(text.length <= 160, `length ${text.length}`)
  assert.match(text, /^[\x20-\x7e]+$/)
  assert.match(buildAlertText({ count: 1, searchId: 'b'.repeat(24) }, 'https://x.com'), /: 1 new home\./)
})

test('STOP and START keywords', () => {
  assert.equal(keywordAction(' stop '), 'stop')
  assert.equal(keywordAction('Unsubscribe'), 'stop')
  assert.equal(keywordAction('START'), 'start')
  assert.equal(keywordAction('stop texting me please'), null)
})

test('Twilio signature check (twilio-node test vector)', () => {
  const url = 'https://mycompany.com/myapp.php?foo=1&bar=2'
  const params = { CallSid: 'CA1234567890ABCDE', Caller: '+12349013030', Digits: '1234', From: '+12349013030', To: '+18005551212' }
  const sig = twilioSignature('12345', url, params)
  assert.equal(sig, '0/KCTR6DLpKmkAf8muzZqo1nDgQ=')
  assert.equal(verifyTwilioSignature('12345', url, params, sig), true)
  assert.equal(verifyTwilioSignature('12345', url, { ...params, Digits: '9' }, sig), false)
})

test('buildAgentText says what went to the lead, with the first home link', () => {
  const t = buildAgentText({
    count: 3,
    leadName: 'Jane Doe',
    searchName: 'Homes near Boca “West”',
    firstAddress: '123 NW 5th Ave, Boca Raton',
    firstUrl: 'https://floridahomefinder.com/listing/A1',
  })
  assert.match(t, /emailed 3 new homes to Jane Doe \("Homes near Boca West"\)\./)
  assert.match(t, /123 NW 5th Ave, Boca Raton https:\/\/floridahomefinder\.com\/listing\/A1$/)
  assert.ok(!/[^\x20-\x7e]/.test(t))
  assert.match(buildAgentText({ count: 1 }), /emailed 1 new home to your lead\.$/)
})
