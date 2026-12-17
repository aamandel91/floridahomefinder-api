import assert from 'node:assert/strict'

import { OPEN_HOUSE_HAS_AGENT_TAG, resolveTags } from './suresend.js'
import { buildKeptAgentAlert, buildThankYouEmail, priceDropLine, toVisitorHome } from './openHouseVisitor.js'
import { OPEN_HOUSE_HOURS, startRecord } from './openHouseSetup.js'

// Tags: the open house tags that already exist in SureSend (Andy 2026-12-17).
const tags = resolveTags({ email: 'v@x.com', formType: 'open_house' })
assert.deepEqual(tags.sort(), ['Open House Attendee', 'Open house', 'in_person', 'website_lead'].sort())
assert.ok(!tags.includes('openhouse-attendee') && !tags.includes('open_house'))

// A visitor with an agent: tagged, and no website_lead (that starts the buyer drip).
const withAgent = resolveTags({
  email: 'v@x.com',
  formType: 'open_house',
  customFields: { working_with_agent: 'yes', buyer_agent_name: 'Pat Smith' },
})
assert.ok(withAgent.includes(OPEN_HOUSE_HAS_AGENT_TAG))
assert.ok(!withAgent.includes('website_lead'))
assert.ok(resolveTags({ email: 'v@x.com', formType: 'open_house', customFields: { working_with_agent: 'no' } }).includes('website_lead'))
// "Yes" without the agent's name does not count (Andy 2026-12-17).
assert.ok(resolveTags({ email: 'v@x.com', formType: 'open_house', customFields: { working_with_agent: 'yes' } }).includes('website_lead'))

// The note and text for the agent who already has the lead.
const alert = buildKeptAgentAlert({
  visitor: 'Jane Doe',
  phone: '561-555-0123',
  email: 'jane@x.com',
  home: '9040 Chauvet Way, Boca Raton, FL, 33496',
  hostName: 'Bob Host',
  agent: { id: 'u-2', email: 'amy@x.com', name: 'Amy Agent' },
})
assert.match(alert.html, /data-mention-id="u-2"/)
assert.match(alert.html, /@Amy Agent<\/span> your lead Jane Doe signed in/)
assert.match(alert.text, /your lead Jane Doe just signed in at the open house at 9040 Chauvet Way.*hosted by Bob Host/)
assert.match(alert.text, /561-555-0123 · jane@x.com/)

// Listing facts and price drops.
const home = toVisitorHome({
  mlsNumber: 'B1',
  boardId: 175,
  listPrice: 2850000,
  originalPrice: 2950000,
  standardStatus: 'Active',
  address: { streetNumber: '9040', streetName: 'Chauvet', streetSuffix: 'Way', city: 'Boca Raton', state: 'FL', zip: '33496' },
  details: { numBedrooms: 4, numBathrooms: 5, sqft: '4103' },
  images: ['ftl/a.jpg'],
})!
assert.equal(home.addressLine, '9040 Chauvet Way')
assert.equal(home.details, '4 Beds · 5 Baths · 4,103 Sq Ft')
assert.equal(home.imageUrl, 'https://cdn.repliers.io/ftl/a.jpg?class=medium')
assert.equal(priceDropLine(home), 'Price dropped $100,000')
assert.equal(priceDropLine({ price: 100, originalPrice: 100 }), undefined)

const email = buildThankYouEmail({
  firstName: 'Jane',
  home,
  similar: [{ ...home, mlsNumber: 'B2', addressLine: '1 Other St' }],
  visitedOn: 'Saturday, December 19',
  siteUrl: 'https://www.floridahomefinder.com/',
  domainDisplay: 'FloridaHomeFinder.com',
})
assert.equal(email.subject, 'Thanks for visiting 9040 Chauvet Way')
assert.match(email.body, /thanks for stopping by the open house on Saturday, December 19/)
assert.match(email.body, /https:\/\/www.floridahomefinder.com\/listing\/B1#contact-form/)
assert.match(email.body, /Similar homes you may like/)
assert.match(email.body, /listing\/B2/)
assert.match(email.text, /We’ll email you if the price drops/)

// A visitor with their own agent gets the same email, minus the saved-home alerts line.
const oneOff = buildThankYouEmail({
  firstName: 'Jane',
  home,
  similar: [],
  visitedOn: 'Saturday, December 19',
  siteUrl: 'https://www.floridahomefinder.com/',
  domainDisplay: 'FloridaHomeFinder.com',
  savedForAlerts: false,
})
assert.match(oneOff.body, /Thanks for visiting|thanks for stopping by/)
assert.doesNotMatch(oneOff.body + oneOff.text, /We saved it for you/)

// A sheet ends on its own after OPEN_HOUSE_HOURS.
const rec = startRecord({
  slug: 's',
  mlsNumber: 'B1',
  agent: { id: 'u', firstName: 'A', lastName: 'B' },
  now: new Date('2026-12-19T15:00:00Z'),
})
assert.equal(OPEN_HOUSE_HOURS, 48)
assert.equal(rec.expiresAt, '2026-12-21T15:00:00.000Z')
assert.equal(rec.published, true)

console.log('openHouseVisitor tests passed')
