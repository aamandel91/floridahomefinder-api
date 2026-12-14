import assert from 'node:assert/strict'
import { test } from 'node:test'

import { buildReportEmail, changeText, etMidnight, reportPeriods, type PeriodStats } from './adminStatsReport.js'

test('etMidnight handles winter and summer offsets', () => {
  assert.equal(etMidnight({ y: 2026, m: 12, d: 14 }).toISOString(), '2026-12-14T05:00:00.000Z')
  assert.equal(etMidnight({ y: 2026, m: 7, d: 4 }).toISOString(), '2026-07-04T04:00:00.000Z')
})

test('weekly period is last Monday to Sunday in Eastern time', () => {
  // Monday Dec 14 2026, 8 AM ET
  const { current, previous } = reportPeriods('weekly', new Date('2026-12-14T13:00:00Z'))
  assert.equal(current.fromDay, '2026-12-07')
  assert.equal(current.toDay, '2026-12-14')
  assert.equal(previous.fromDay, '2026-11-30')
  assert.equal(previous.toDay, '2026-12-07')
  assert.equal(current.label, 'Week of Dec 7 to Dec 13')
  // Late Sunday night ET (already Monday in UTC) is still the same week.
  assert.equal(reportPeriods('weekly', new Date('2026-12-14T03:00:00Z')).current.fromDay, '2026-11-30')
})

test('monthly period is the last calendar month, across a year end', () => {
  const { current, previous } = reportPeriods('monthly', new Date('2027-01-01T13:00:00Z'))
  assert.equal(current.fromDay, '2026-12-01')
  assert.equal(current.toDay, '2027-01-01')
  assert.equal(current.label, 'December 2026')
  assert.equal(previous.fromDay, '2026-11-01')
})

test('changeText', () => {
  assert.equal(changeText(5, 5), 'same')
  assert.equal(changeText(3, 0), 'new')
  assert.equal(changeText(12, 10), '+20%')
  assert.equal(changeText(9, 10), '-10%')
})

test('buildReportEmail lists numbers, form leads and top homes', () => {
  const zero: PeriodStats = {
    newSignups: 0, activeVisitors: 0, homeViews: 0, savedSearchesCreated: 0,
    alertEmailsSent: 0, alertEmailsOpened: 0, alertEmailsClicked: 0, formLeads: {},
  }
  const { current, previous } = reportPeriods('weekly', new Date('2026-12-14T13:00:00Z'))
  const email = buildReportEmail(
    {
      kind: 'weekly', current, previous,
      now: { ...zero, newSignups: 12, alertEmailsSent: 10, alertEmailsClicked: 2, formLeads: { tour_request: 3 } },
      before: { ...zero, newSignups: 10 },
      activeAlertSearches: 40,
      topHomes: [{ mlsNumber: 'F1000', views: 9, visitors: 4 }],
    },
    'https://example.com/',
  )
  assert.match(email.subject, /^Weekly site stats: Week of Dec 7/)
  assert.match(email.text, /New sign-ups: 12 \(\+20%\)/)
  assert.match(email.text, /Tour requests: 3 \(new\)/)
  assert.match(email.text, /clicked: 20%/)
  assert.match(email.html, /https:\/\/example\.com\/listing\/F1000/)
})
