import assert from 'node:assert/strict'

import {
  buildEmailClickActivity,
  buildEmailOpenActivity,
  isAllowedClickTarget,
  openPixelPath,
  trackedListingUrl,
} from './emailEngagement.js'
import { verifyEngagementToken } from '../lib/emailEngagementToken.js'

const EMAIL = 'lead@example.com'

// ─── trackedListingUrl: utm_medium=email + signed token ────────
const url = trackedListingUrl('https://floridacountryclubhomes.com/listing/FLS123456', {
  email: EMAIL,
  mlsNumber: 'FLS123456',
  campaign: 'digest:abc123',
})
const parsed = new URL(url)
assert.equal(parsed.searchParams.get('utm_medium'), 'email')
assert.equal(parsed.searchParams.get('utm_campaign'), 'digest:abc123')
const token = parsed.searchParams.get('le')
assert.ok(token, 'lead token present')
const payload = verifyEngagementToken(token!, 'click')
assert.equal(payload?.email, EMAIL)
assert.equal(payload?.mlsNumber, 'FLS123456')

// Existing query strings are preserved (? vs &)
const withQuery = trackedListingUrl('https://x.com/listing/FLS1?boardId=4', {
  email: EMAIL,
})
assert.ok(withQuery.includes('boardId=4&utm_medium=email'))

// ─── openPixelPath: /backend route, open-purpose token ─────────
const pixelPath = openPixelPath({ email: EMAIL, campaign: 'digest:abc123' })
assert.ok(pixelPath.startsWith('/backend/email-engagement/open/'))
const pixelToken = decodeURIComponent(
  pixelPath.slice('/backend/email-engagement/open/'.length),
)
assert.equal(verifyEngagementToken(pixelToken, 'open')?.email, EMAIL)
assert.equal(verifyEngagementToken(pixelToken, 'click'), null)

// ─── Click activity: Ruuster parity shape ──────────────────────
const clickActivity = buildEmailClickActivity({
  email: EMAIL,
  mlsNumber: 'FLS123456',
  campaign: 'digest:abc123',
  landingUrl: 'https://floridacountryclubhomes.com/listing/FLS123456?utm_medium=email',
  property: {
    mlsNumber: 'FLS123456',
    address: '12 Ocean Dr, Naples, FL',
    price: 845000,
    url: 'https://floridacountryclubhomes.com/listing/FLS123456',
  },
})
assert.equal(clickActivity.eventType, 'email_click')
assert.equal(clickActivity.ruusterEvent, 'lead.email_click')
assert.equal(clickActivity.property?.mlsNumber, 'FLS123456')
assert.equal(clickActivity.property?.price, 845000)
assert.equal(clickActivity.metadata?.['medium'], 'email')
assert.equal(clickActivity.metadata?.['campaign'], 'digest:abc123')
// No tags / tasks / notes — clicks are timeline events only.
assert.equal(clickActivity.tags, undefined)
assert.equal(clickActivity.task, undefined)
assert.equal(clickActivity.note, undefined)

// MLS omitted (e.g. "view all" CTA) → no property block
const noMls = buildEmailClickActivity({ email: EMAIL, campaign: 'digest:x' })
assert.equal(noMls.property, undefined)

// ─── Open activity: informational only ─────────────────────────
const openActivity = buildEmailOpenActivity({
  email: EMAIL,
  campaign: 'digest:abc123',
})
assert.equal(openActivity.eventType, 'email_open')
assert.equal(openActivity.ruusterEvent, 'lead.email_open')
assert.equal(openActivity.metadata?.['medium'], 'email')
assert.equal(openActivity.tags, undefined)
assert.equal(openActivity.task, undefined)
assert.equal(openActivity.note, undefined)

console.log('emailEngagement.test.ts: all assertions passed')

// ─── isAllowedClickTarget: redirect only to the allowed site over https ────────
{
  const allowed = ['floridacountryclubhomes.com']
  assert.equal(isAllowedClickTarget('https://floridacountryclubhomes.com/listing/A1?utm_medium=email', allowed), true)
  assert.equal(isAllowedClickTarget('https://www.floridacountryclubhomes.com/homes/x', allowed), true)
  assert.equal(isAllowedClickTarget('https://evil.com/?floridacountryclubhomes.com', allowed), false)
  assert.equal(isAllowedClickTarget('https://floridacountryclubhomes.com.evil.com/', allowed), false)
  assert.equal(isAllowedClickTarget('http://floridacountryclubhomes.com/', allowed), false)
  assert.equal(isAllowedClickTarget('not a url', allowed), false)
}
