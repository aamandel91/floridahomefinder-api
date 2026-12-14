import { test } from 'node:test'
import assert from 'node:assert/strict'

import { normalizeFromPath, validateRedirects } from './urlRedirects.js'
import { normalizeRegistrationGate, DEFAULT_REGISTRATION_GATE } from './registrationGate.js'
import { normalizeEmailSwitches, DEFAULT_EMAIL_SWITCHES } from './emailSwitches.js'
import { parseSendCampaign, sendCampaign } from './emailSendLog.js'

test('normalizeFromPath strips host, query, case and trailing slash', () => {
  assert.equal(normalizeFromPath('https://www.floridahomefinder.com/Boca-Raton/?x=1#a'), '/boca-raton')
  assert.equal(normalizeFromPath('old//page/'), '/old/page')
  assert.equal(normalizeFromPath('/'), '/')
})

test('validateRedirects accepts good rows and defaults to permanent', () => {
  const r = validateRedirects([{ from: '/Old/', to: '/new' }, { from: '/x', to: 'https://a.com/y', permanent: false }])
  assert.ok('redirects' in r)
  assert.deepEqual(r.redirects, [
    { from: '/old', to: '/new', permanent: true },
    { from: '/x', to: 'https://a.com/y', permanent: false },
  ])
})

test('validateRedirects rejects loops, duplicates, admin paths and bad targets', () => {
  assert.ok('error' in validateRedirects([{ from: '/a', to: '/A/' }]))
  assert.ok('error' in validateRedirects([{ from: '/a', to: '/b' }, { from: '/A', to: '/c' }]))
  assert.ok('error' in validateRedirects([{ from: '/admin/x', to: '/b' }]))
  assert.ok('error' in validateRedirects([{ from: '/a', to: 'http://insecure.com' }]))
  assert.ok('error' in validateRedirects([{ from: '/a', to: '//evil.com' }]))
  assert.ok('error' in validateRedirects([{ from: '/', to: '/b' }]))
})

test('normalizeRegistrationGate fills defaults and clamps views', () => {
  assert.deepEqual(normalizeRegistrationGate(undefined), DEFAULT_REGISTRATION_GATE)
  // Andy's Sierra settings: PPC required on every listing, everyone else suggested after 3.
  assert.deepEqual(DEFAULT_REGISTRATION_GATE.ppc, { enabled: true, freeViews: 0, mode: 'forced' })
  assert.deepEqual(DEFAULT_REGISTRATION_GATE.organic, { enabled: true, freeViews: 3, mode: 'optional' })
  const g = normalizeRegistrationGate({ organic: { freeViews: 99, mode: 'optional' }, ppc: { enabled: false, mode: 'bogus' } })
  assert.deepEqual(g.organic, { enabled: true, freeViews: 50, mode: 'optional' })
  assert.deepEqual(g.ppc, { enabled: false, freeViews: 0, mode: 'forced' })
})

test('normalizeEmailSwitches keeps booleans only', () => {
  assert.deepEqual(normalizeEmailSwitches(null), DEFAULT_EMAIL_SWITCHES)
  const s = normalizeEmailSwitches({ autoSearchAlerts: false, homeValueUpdates: 'no', extra: false })
  assert.equal(s.autoSearchAlerts, false)
  assert.equal(s.homeValueUpdates, true)
  assert.equal('extra' in s, false)
})

test('send campaign round-trips', () => {
  const id = 'a'.repeat(24)
  assert.deepEqual(parseSendCampaign(sendCampaign('home_value', id)), { type: 'home_value', refId: id })
  assert.equal(parseSendCampaign('digest:' + id), null)
})
