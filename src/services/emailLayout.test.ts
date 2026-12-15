import { test } from 'node:test'
import assert from 'node:assert/strict'

import { brandEmail, brandFooter } from './emailLayout.js'

test('footer shows the assigned agent with headshot, and the stop links at the bottom', () => {
  const html = brandEmail({
    headline: 'Hi',
    body: '<p>BODY</p>',
    agent: { name: 'Dana Agent', phone: '(561) 555-1234', email: 'dana@x.com', headshotUrl: 'https://x/dana.jpg', title: 'Buyer Specialist' },
    stop: { url: 'https://x/stop/1', label: 'Stop this alert' },
    unsubscribeAll: 'https://x/stop/all',
  })
  assert.match(html, /Dana Agent/)
  assert.match(html, /https:\/\/x\/dana\.jpg/)
  assert.match(html, /tel:5615551234/)
  assert.match(html, /Unsubscribe from all emails/)
  assert.ok(html.indexOf('BODY') < html.indexOf('Stop this alert'))
  assert.doesNotMatch(html, /border-radius/)
})

test('no agent: team name and phone, no unsubscribe-all link unless asked', () => {
  const html = brandFooter({ why: 'Because.' })
  assert.match(html, /The Mandel Team/)
  assert.match(html, /\(954\) 280-5673/)
  assert.doesNotMatch(html, /Unsubscribe from all/)
})

test('a Country Club brand links the footer to that site and keeps the team logo', () => {
  const html = brandEmail({
    headline: 'Hi',
    body: '',
    brand: { siteUrl: 'https://floridacountryclubhomes.com', domainDisplay: 'FloridaCountryClubHomes.com' },
  })
  assert.match(html, /href="https:\/\/floridacountryclubhomes\.com"[^>]*>FloridaCountryClubHomes\.com</)
  assert.match(html, /<a href="https:\/\/floridacountryclubhomes\.com"><img src="[^"]*\/brand\/mandel-team-logo/)
  assert.doesNotMatch(html, /floridacountryclubhomes\.com\/brand\//)
})
