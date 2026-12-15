import assert from 'node:assert/strict'

import {
  NEW_AREA_LISTING_THRESHOLD,
  NEW_AREA_WINDOW_DAYS,
  REENGAGED_QUIET_DAYS,
  RULE_TAG_TTL_DAYS,
  SPECIFIC_HOME_VIEW_THRESHOLD,
  SPECIFIC_HOME_WINDOW_DAYS,
  TAG_BROWSING_NEW_AREA,
  TAG_REENGAGED_BUYER,
  TAG_SPECIFIC_HOME,
  TAG_VIEWING_RENTALS,
  browsingNewAreaReached,
  buildFixerUpperNote,
  isFixerCondition,
  isFixerSearch,
  buildBrowsingNewAreaNote,
  buildSpecificHomeNote,
  isReengagement,
  specificHomeReached,
} from './leadTags.js'
import { DAY_MS } from './viewEvents.js'
import { resolveTags } from './suresend.js'

// ─── Spec constants match the brief ────────────────────────────
assert.equal(REENGAGED_QUIET_DAYS, 14)
assert.equal(SPECIFIC_HOME_VIEW_THRESHOLD, 10)
assert.equal(SPECIFIC_HOME_WINDOW_DAYS, 7)
assert.equal(NEW_AREA_LISTING_THRESHOLD, 3)
assert.equal(NEW_AREA_WINDOW_DAYS, 60)
assert.equal(RULE_TAG_TTL_DAYS, 30)

// ─── "Reengaged Buyer" — view/favorite after ≥14 quiet days ────
const now = new Date('2026-10-26T12:00:00Z')
assert.equal(isReengagement(null, now), false, 'brand-new lead is not reengaged')
assert.equal(isReengagement(undefined, now), false)
assert.equal(
  isReengagement(new Date(now.getTime() - 13 * DAY_MS), now),
  false,
  '13 days quiet is not enough',
)
assert.equal(
  isReengagement(new Date(now.getTime() - 14 * DAY_MS), now),
  true,
  'exactly 14 days qualifies',
)
assert.equal(isReengagement(new Date(now.getTime() - 45 * DAY_MS), now), true)
assert.equal(
  isReengagement(new Date(now.getTime() + DAY_MS), now),
  false,
  'clock skew forward never fires',
)

// ─── "Specific Home Interest" — ≥10 views of one listing in 7d ─
assert.equal(specificHomeReached(9), false)
assert.equal(specificHomeReached(10), true, 'threshold is inclusive')
assert.equal(specificHomeReached(23), true)

const homeNote = buildSpecificHomeNote({
  where: '12 Ocean Dr, Naples',
  mlsNumber: 'FLS123456',
  viewsInWindow: 10,
})
assert.ok(homeNote.subject.includes('Specific Home Interest'))
assert.ok(homeNote.subject.includes('12 Ocean Dr'))
assert.ok(homeNote.body.includes('10 times in the last 7 days'))
assert.ok(homeNote.body.includes('FLS123456'))

// ─── "Browsing New Area" — ≥3 listings in a new zip within 60d ─
assert.equal(browsingNewAreaReached(2, false), false, 'two listings is not enough')
assert.equal(browsingNewAreaReached(3, false), true)
assert.equal(browsingNewAreaReached(7, false), true)
assert.equal(
  browsingNewAreaReached(5, true),
  false,
  'prior views in the zip disqualify — area is not new',
)

const areaNote = buildBrowsingNewAreaNote({ zip: '34102', distinctListings: 3 })
assert.ok(areaNote.subject.includes('34102'))
assert.ok(areaNote.body.includes('34102'))
assert.ok(areaNote.body.includes('3 different listings'))
assert.ok(areaNote.body.includes('60 days'))

// ─── Tag names are the exact Zillow-parity strings ─────────────
assert.equal(TAG_REENGAGED_BUYER, 'Reengaged Buyer')
assert.equal(TAG_SPECIFIC_HOME, 'Specific Home Interest')
assert.equal(TAG_BROWSING_NEW_AREA, 'Browsing New Area')
assert.equal(TAG_VIEWING_RENTALS, 'Viewing Rentals')

// ─── "Requested Home Value" — estimate form ────────────────────
const estimateTags = resolveTags({ email: 'l@x.com', formType: 'estimate' })
assert.ok(estimateTags.includes('Requested Home Value'))
assert.ok(estimateTags.includes('home_value_estimate'), 'existing tag kept')

// ─── "Requested Financing" — financing form ────────────────────
const financingTags = resolveTags({ email: 'l@x.com', formType: 'financing_request' })
assert.ok(financingTags.includes('Requested Financing'))
assert.ok(financingTags.includes('Website Financing Requested'), 'existing tag kept')
assert.ok(!financingTags.includes('website_lead'), 'buyer drip still suppressed')

// ─── Insurance quote form (broker CTA on the listing page) ─────
const insuranceTags = resolveTags({ email: 'l@x.com', formType: 'insurance_request' })
assert.ok(insuranceTags.includes('Website Insurance Quote Requested'))
assert.ok(insuranceTags.includes('website_lead'), 'insurance requester is still a buyer lead')

// ─── Tour / offer already tagged (no duplicates added) ─────────
const tourTags = resolveTags({ email: 'l@x.com', formType: 'tour_request' })
assert.ok(tourTags.includes('Website Tour Requested'))
const offerTags = resolveTags({ email: 'l@x.com', formType: 'offer_request' })
assert.ok(offerTags.includes('Website Start An Offer'))

// Fixer-upper investor tag
assert.equal(isFixerCondition('poor'), true)
assert.equal(isFixerCondition('below average'), true)
assert.equal(isFixerCondition('average'), false)
assert.equal(isFixerCondition(undefined), false)
assert.equal(isFixerSearch({ kitchenQuality: ['below average', 'average'] }), true)
assert.equal(isFixerSearch({ overallQuality: 'poor' }), true)
assert.equal(isFixerSearch({ overallQuality: ['excellent'] }), false)
assert.equal(isFixerSearch({ mls: { quality: { bathroomQuality: ['poor'] } } }), true)
assert.equal(isFixerSearch({ city: 'Weston' }), false)
const viewNote = buildFixerUpperNote({ homes: [{ mlsNumber: 'A1', label: '1 Main St' }, { mlsNumber: 'A2' }, { mlsNumber: 'A3' }] })
assert.match(viewNote.subject, /3 homes needing work/)
assert.match(viewNote.body, /1 Main St \(MLS# A1\)/)
assert.match(viewNote.body, /MLS# A2 \(MLS# A2\)/)
const searchNote = buildFixerUpperNote({ homes: [], fromSearch: 'Weston fixers' })
assert.match(searchNote.body, /"Weston fixers"/)

console.log('leadTags.test.ts: all assertions passed')
