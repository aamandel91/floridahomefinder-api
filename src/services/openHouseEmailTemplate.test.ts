import { test } from 'node:test'
import assert from 'node:assert/strict'

import { buildOpenHouseEmail, type Home } from './openHouseEmailTemplate.js'

const home = (mls: string): Home => ({
  mlsNumber: mls,
  price: 1_075_000,
  addressLine: '22640 Caravelle Circle',
  cityLine: 'Boca Raton, FL',
  details: '3 bd · 3 ba',
  openHouses: [{ date: '2026-12-19', start: 780, end: 900, label: 'Sat, Dec 19 · 1 PM – 3 PM' }],
})

test('saved homes and matches sections, showing button, stop link, no agent info', () => {
  const e = buildOpenHouseEmail({ firstName: 'Dana', stopUrl: 'https://x/stop/t', saved: [home('A1')], matches: [home('B2')], more: 3 })
  assert.equal(e.subject, '2 open houses for you this weekend, including homes you saved')
  assert.match(e.html, /Homes you saved/)
  assert.match(e.html, /Weekend open houses/)
  assert.match(e.html, /Open Sat, Dec 19 · 1 PM – 3 PM/)
  assert.match(e.html, /\/listing\/A1#contact-form/)
  assert.match(e.html, /Confirm before you go/)
  assert.match(e.html, /Plus 3 more/)
  assert.match(e.html, /https:\/\/x\/stop\/t/)
  assert.doesNotMatch(e.html, /Listing courtesy|Listed by/i)
  assert.match(e.html, /We found 2 Boca Raton open houses for you/)
  assert.match(e.html, /#0B0B0B/)
  assert.match(e.html, /mandel-team-logo-two-color-black-960\.png/)
  assert.doesNotMatch(e.html, /border-radius/)
  assert.match(e.text, /Stop open house emails: https:\/\/x\/stop\/t/)
})

test('no saved section when there are none', () => {
  const e = buildOpenHouseEmail({ stopUrl: 's', saved: [], matches: [home('B2')], more: 0 })
  assert.doesNotMatch(e.html, /Homes you saved/)
  assert.equal(e.subject, '1 open house this weekend matches your search')
})
