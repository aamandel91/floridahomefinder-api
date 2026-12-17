import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_SITE_CONFIG,
  emailPhone,
  normalizeSiteConfig,
  postalAddress,
  publicSiteConfig,
  siteConfigProblems,
} from './siteConfig.js'
import { jobCron, normalizeEmailSchedules, scheduleHour, scheduleToCron } from './emailSchedules.js'
import { normalizeSynagogueList, synagogueListProblems } from './synagogueList.js'

test('blank fields keep the built-in values', () => {
  assert.deepEqual(normalizeSiteConfig({}), DEFAULT_SITE_CONFIG)
  assert.deepEqual(normalizeSiteConfig({ business: { phone: '', email: '  ' } }), DEFAULT_SITE_CONFIG)
})

test('admin values replace the built-in ones', () => {
  const c = normalizeSiteConfig({
    business: { phone: '(561) 555-0100', street: '1 Main St', city: 'Boca Raton', zip: '33432' },
    leadRouting: { fallbackAgentEmail: 'Agent@Example.com' },
    sellOffer: { cashCloseDays: 14, options: [{ title: 'Cash Now' }] },
  })
  assert.equal(c.business.phone, '561-555-0100')
  assert.equal(emailPhone(c), '(561) 555-0100')
  assert.equal(postalAddress(c), '1 Main St, Boca Raton, FL 33432')
  assert.equal(c.leadRouting.fallbackAgentEmail, 'agent@example.com')
  assert.equal(c.sellOffer.cashCloseDays, 14)
  assert.equal(c.sellOffer.options[0]!.title, 'Cash Now')
  assert.equal(c.sellOffer.options[0]!.description, DEFAULT_SITE_CONFIG.sellOffer.options[0]!.description)
  assert.equal(c.sellOffer.options.length, 4)
})

test('bad values are refused with plain reasons', () => {
  const problems = siteConfigProblems({
    business: { phone: '123', email: 'nope', social: { facebook: 'facebook.com/x' } },
    leadRouting: { fallbackAgentEmail: 'x' },
    tracking: { googleAdsId: 'G-123', metaPixelId: 'abc' },
  })
  assert.equal(problems.length, 6)
  assert.deepEqual(siteConfigProblems({}), [])
})

test('the public settings leave lead routing out', () => {
  assert.equal('leadRouting' in publicSiteConfig(DEFAULT_SITE_CONFIG), false)
})

test('email send times turn into cron schedules', () => {
  const s = normalizeEmailSchedules({ openHouseEmails: { day: 4, time: '07:15' }, homeValueUpdates: { day: 3, time: '25:00' } })
  assert.equal(scheduleToCron(s.openHouseEmails), '15 7 * * 4')
  assert.equal(scheduleToCron(s.homeValueUpdates), '0 9 * * *')
  assert.equal(scheduleToCron(s.soldAlerts), '30 6 * * 1')
})

test('lead emails run every hour of their day; admin stats run once', () => {
  const s = normalizeEmailSchedules({ openHouseEmails: { day: 4, time: '07:15' }, soldAlerts: { day: 1, time: '22:30' } })
  assert.equal(jobCron('openHouseEmails', s.openHouseEmails), '15 7-21 * * 4')
  assert.equal(jobCron('soldAlerts', s.soldAlerts), '30 7-22 * * 1')
  assert.equal(jobCron('homeValueUpdates', s.homeValueUpdates), '0 7-21 * * *')
  assert.equal(jobCron('openHouseEmails', { day: 5, time: '06:30' }), '30 6-21 * * 5')
  assert.equal(jobCron('adminStatsWeekly', s.adminStatsWeekly), '0 8 * * 1')
  assert.equal(scheduleHour(s.soldAlerts), 22)
})


test('synagogue list: good additions save, bad ones are refused', () => {
  const good = {
    added: [{ slug: 'new-shul-boca', name: 'New Shul', address: '1 Main St, Boca Raton, FL 33432', lat: 26.35, lng: -80.1, county: 'Palm Beach' }],
    edits: { 'boca-raton-synagogue-brs': { name: 'BRS' } },
    hidden: ['young-israel-of-hollywood-ft-lauderdale'],
  }
  assert.deepEqual(synagogueListProblems(good), [])
  assert.deepEqual(normalizeSynagogueList(good), good)
  const bad = { added: [{ slug: 'Bad Slug', name: 'X', address: 'Boca', lat: 40, lng: -74, county: '' }] }
  assert.equal(synagogueListProblems(bad).length, 4)
})
