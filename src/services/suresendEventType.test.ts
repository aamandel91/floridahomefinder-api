import assert from 'node:assert/strict'

import { leadEventType } from './suresend.js'

const prop = { propertyAddress: '1 Main St', mlsNumber: 'A1' }

assert.equal(leadEventType({ email: 'a@b.com', formType: 'registration' }), 'registration')
assert.equal(leadEventType({ email: 'a@b.com', formType: 'open_house', ...prop }), 'visited_open_house')
assert.equal(leadEventType({ email: 'a@b.com', formType: 'estimate' }), 'seller_inquiry')
assert.equal(
  leadEventType({ email: 'a@b.com', formType: 'contact', source: 'sell_page', propertyAddress: '9 Home Rd' }),
  'seller_inquiry',
)
assert.equal(leadEventType({ email: 'a@b.com', formType: 'tour_request', ...prop }), 'property_inquiry')
assert.equal(leadEventType({ email: 'a@b.com', formType: 'contact_request', ...prop }), 'property_inquiry')
assert.equal(leadEventType({ email: 'a@b.com', formType: 'contact' }), 'general_inquiry')
assert.equal(
  leadEventType({ email: 'a@b.com', formType: 'notification', source: 'site_save_search' }),
  'saved_property_search',
)
assert.equal(
  leadEventType({ email: 'a@b.com', formType: 'notification', source: 'property_watcher', ...prop }),
  'form_submission',
)
assert.equal(leadEventType({ email: 'a@b.com', formType: 'club_document_unlock' }), 'form_submission')
