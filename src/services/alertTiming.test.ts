import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  dueHourQuery,
  easternParts,
  isDueAtHour,
  isHotLead,
  preferredSendHour,
  startOfEasternDay,
  combinedSections,
  type Activity,
} from './alertTiming.js'
import type { CrmListingPreview } from './crmSavedSearchEmail.js'

const now = new Date('2026-12-17T17:00:00Z') // noon Eastern
/** `hoursEt` o'clock Eastern, `daysAgo` days back (December = UTC-5). */
const et = (daysAgo: number, hoursEt: number, min = 0) =>
  new Date(Date.UTC(2026, 11, 17 - daysAgo, hoursEt + 5, min))

test('Eastern hour and day', () => {
  assert.deepEqual(easternParts(new Date('2026-12-17T03:30:00Z')), { hour: 22, day: '2026-12-16' })
  assert.equal(startOfEasternDay(now).toISOString(), '2026-12-17T05:00:00.000Z')
})

test('send hour follows the hour the lead is active', () => {
  const evening: Activity[] = [1, 2, 3, 4].map((d) => ({ at: et(d, 19, 40), kind: 'click' }))
  assert.equal(preferredSendHour(evening, now), 19)
  // Neighbouring hours pull together: 7:55 PM and 8:05 PM views plus clicks at 8.
  const mixed: Activity[] = [
    { at: et(1, 19, 55), kind: 'view' },
    { at: et(2, 20, 5), kind: 'click' },
    { at: et(3, 20, 10), kind: 'open' },
    { at: et(4, 9, 0), kind: 'view' },
  ]
  assert.equal(preferredSendHour(mixed, now), 20)
})

test('not enough history keeps the default send', () => {
  assert.equal(preferredSendHour([{ at: et(1, 19), kind: 'click' }, { at: et(1, 19), kind: 'click' }], now), undefined)
  // Plenty of weight but all on one day.
  const oneDay: Activity[] = Array.from({ length: 6 }, () => ({ at: et(1, 19), kind: 'click' as const }))
  assert.equal(preferredSendHour(oneDay, now), undefined)
  // Older than 60 days is ignored.
  const old: Activity[] = [70, 71, 72, 73].map((d) => ({ at: et(d, 19), kind: 'click' }))
  assert.equal(preferredSendHour(old, now), undefined)
})

test('send hour stays between 7 AM and 9 PM', () => {
  const night: Activity[] = [1, 2, 3].map((d) => ({ at: et(d, 23, 30), kind: 'click' }))
  assert.equal(preferredSendHour(night, now), 21)
  const early: Activity[] = [1, 2, 3].map((d) => ({ at: et(d, 5, 10), kind: 'click' }))
  assert.equal(preferredSendHour(early, now), 7)
})

test('hot lead: 8+ views over 2+ days in the last 3 days', () => {
  const views = [...Array.from({ length: 5 }, () => et(0, 9)), ...Array.from({ length: 3 }, () => et(1, 20))]
  assert.equal(isHotLead(views, now), true)
  assert.equal(isHotLead(views.slice(1), now), false) // 7 views
  assert.equal(isHotLead(Array.from({ length: 12 }, () => et(0, 9)), now), false) // one day only
  assert.equal(isHotLead(Array.from({ length: 12 }, (_, i) => et(5 + (i % 2), 9)), now), false) // too old
})

test('hourly run picks searches whose hour has come', () => {
  assert.deepEqual(dueHourQuery(5), { $or: [{ sendHour: { $lte: 5 } }] })
  assert.deepEqual(dueHourQuery(6), {
    $or: [{ sendHour: { $lte: 6 } }, { sendHour: { $exists: false } }, { sendHour: null }],
  })
})

test('combined email shows each home once and drops empty sections', () => {
  const l = (mlsNumber: string) => ({ mlsNumber }) as CrmListingPreview
  const out = combinedSections([
    { id: 'own', listings: [l('A'), l('B')] },
    { id: 'agent', listings: [l('B'), l('C')] },
    { id: 'picked', listings: [l('A'), l('C')] },
  ])
  assert.deepEqual(
    out.map((s) => [s.id, s.shown.map((x) => x.mlsNumber)]),
    [
      ['own', ['A', 'B']],
      ['agent', ['C']],
    ],
  )
})

test('lead emails go out in the lead\'s hour, or the default hour without history', () => {
  assert.equal(isDueAtHour(19, 9, 19), true)
  assert.equal(isDueAtHour(19, 9, 9), false)
  assert.equal(isDueAtHour(undefined, 9, 9), true)
  assert.equal(isDueAtHour(undefined, 9, 10), false)
  // Catch-up (home value updates): due any hour after theirs that day.
  assert.equal(isDueAtHour(8, 9, 12, true), true)
  assert.equal(isDueAtHour(14, 9, 12, true), false)
})
