import { test } from 'node:test'
import assert from 'node:assert/strict'

import { clockMinutes, openHouseSubject, pickHomes, weekendOpenHouses, weekendWindow } from './openHouseWeekend.js'

// Friday Dec 18 2026, 9:00 AM Eastern.
const FRIDAY_9AM = new Date('2026-12-18T14:00:00Z')

test('Friday run covers Friday through Sunday (Eastern)', () => {
  assert.deepEqual(weekendWindow(FRIDAY_9AM), { from: '2026-12-18', to: '2026-12-20' })
  // Late Thursday UTC is still Thursday in Florida.
  assert.deepEqual(weekendWindow(new Date('2026-12-18T03:00:00Z')), { from: '2026-12-17', to: '2026-12-20' })
})

test('clock formats', () => {
  assert.equal(clockMinutes('13:00'), 780)
  assert.equal(clockMinutes('1:30 PM'), 810)
  assert.equal(clockMinutes('12:00 PM'), 720)
  assert.equal(clockMinutes('2026-12-19T18:00:00Z'), 780)
  assert.equal(clockMinutes(null), null)
})

test('keeps weekend in-person open houses, soonest first', () => {
  const list = weekendOpenHouses(
    {
      a: { date: '2026-12-20', startTime: '13:00', endTime: '16:00' },
      b: { date: '2026-12-19', startTime: '11:00', endTime: '14:00' },
      c: { date: '2026-12-19', startTime: '13:00', type: 'Virtual' },
      d: { date: '2026-12-19', startTime: '13:00', status: 'Cancelled' },
      e: { date: '2026-12-21', startTime: '13:00' },
      f: { date: '2026-12-18', startTime: '07:00', endTime: '08:30' },
      g: { date: '2026-12-18', startTime: '17:00', endTime: '19:00' },
      h: { date: '2026-12-19', startTime: '13:00', status: 'Deleted' },
    },
    weekendWindow(FRIDAY_9AM),
    FRIDAY_9AM,
  )
  assert.deepEqual(
    list.map((o) => o.label),
    ['Fri, Dec 18 · 5 PM – 7 PM', 'Sat, Dec 19 · 11 AM – 2 PM', 'Sun, Dec 20 · 1 PM – 4 PM'],
  )
})

test('saved homes first, no home twice, at most 12', () => {
  const h = (n: number) => ({ mlsNumber: `M${n}` })
  const out = pickHomes([h(1), h(2)], [h(2), ...Array.from({ length: 15 }, (_, i) => h(i + 3))])
  assert.deepEqual(out.saved.map((x) => x.mlsNumber), ['M1', 'M2'])
  assert.equal(out.matches.length, 10)
  assert.equal(out.matches[0]!.mlsNumber, 'M3')
  assert.equal(out.more, 5)
})

test('subject lines', () => {
  assert.equal(openHouseSubject(1, false), '1 open house this weekend matches your search')
  assert.equal(openHouseSubject(1, true), 'A home you saved is open this weekend')
  assert.equal(openHouseSubject(5, false), '5 open houses this weekend match your search')
})

test('Repliers shape: array, UTC instants, Deleted entries dropped', () => {
  const list = weekendOpenHouses(
    [
      { date: '2026-12-12', startTime: '2026-12-12T16:00:00.000-00:00', endTime: '2026-12-12T19:00:00.000-00:00', type: 'Public', status: 'Deleted' },
      { date: '2026-12-20', startTime: '2026-12-20T16:00:00.000-00:00', endTime: '2026-12-20T19:00:00.000-00:00', type: 'Public', status: 'Active' },
      { date: '2026-12-19', startTime: '2026-12-19T16:00:00.000-00:00', endTime: '2026-12-19T19:00:00.000-00:00', type: 'Public', status: 'Deleted' },
    ],
    weekendWindow(FRIDAY_9AM),
    FRIDAY_9AM,
  )
  assert.deepEqual(list.map((o) => o.label), ['Sun, Dec 20 · 11 AM – 2 PM'])
})
