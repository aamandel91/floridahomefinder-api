import assert from 'node:assert/strict'
import { test } from 'node:test'

import { classifyPages, healthRanges } from './seoHealth.js'

test('28-day windows end 3 days ago', () => {
  assert.deepEqual(healthRanges(new Date('2026-12-17T12:00:00Z')), {
    start: '2026-11-17',
    end: '2026-12-14',
    prevStart: '2026-10-20',
    prevEnd: '2026-11-16',
  })
})

test('almost page 1 and slipping', () => {
  const r = (page: string, position: number, impressions: number, clicks = 0) => ({ page, position, impressions, clicks })
  const out = classifyPages(
    [
      r('/boca-raton/pool-homes', 11.2, 400, 3), // almost
      r('/weston', 4.1, 900, 60), // page 1, fine
      r('/delray-beach', 15, 10), // too few impressions
      r('/coral-springs', 9.5, 200, 2), // almost and slipping (was 5)
      r('/parkland', 3, 300, 10), // lost clicks 40 -> 10
    ],
    [r('/coral-springs', 5, 250, 12), r('/parkland', 3, 320, 40), r('/gone', 6, 500, 25)],
  )
  assert.deepEqual(out.almostPage1.map((x) => x.page), ['/boca-raton/pool-homes', '/coral-springs'])
  assert.deepEqual(out.slipping.map((x) => x.page).sort(), ['/coral-springs', '/gone', '/parkland'])
  assert.equal(out.slipping.find((x) => x.page === '/coral-springs')?.prevPosition, 5)
})
