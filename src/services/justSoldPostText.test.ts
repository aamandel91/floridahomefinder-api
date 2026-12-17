import { test } from 'node:test'
import assert from 'node:assert/strict'

import { buildJustSoldPost, justSoldSlug, median, pickArea, type AreaStats } from './justSoldPostText.js'

const sale = {
  mlsNumber: 'A1',
  street: '123 NW 5th Ave #4',
  city: 'Boca Raton',
  zip: '33432',
  neighborhood: 'Boca Pointe',
  soldPrice: 515_000,
  listPrice: 525_000,
  originalPrice: 549_000,
  closedAt: new Date('2026-11-20T17:00:00Z'),
  daysOnMarket: 21,
  beds: 3,
  baths: 2,
  sqft: 1_500,
}
const area: AreaStats = { label: 'Boca Pointe', scope: 'neighborhood', count: 8, medianPrice: 480_000, medianPricePerSqft: 320, medianDays: 45, medianSaleToList: 0.96 }
const links = { site: 'https://x.com', cityUrl: 'https://x.com/boca-raton', neighborhoodUrl: 'https://x.com/boca-raton/boca-pointe', listingUrl: 'https://x.com/listing/A1', agentName: 'Pat Lee', agentUrl: 'https://x.com/team/pat-lee' }

test('slug carries the address, city and zip', () => {
  assert.equal(justSoldSlug(sale), 'just-sold-123-nw-5th-ave-unit-4-boca-raton-fl-33432')
})

test('median keeps zero (a 0-day sale) and skips missing values', () => {
  assert.equal(median([0, 10, NaN, 20]), 10)
  assert.equal(median([]), undefined)
})

test('area floors: neighborhood needs 3 sales, city 10, else no post', () => {
  const city: AreaStats = { ...area, label: 'Boca Raton', scope: 'city', count: 40 }
  assert.equal(pickArea({ ...area, count: 3 }, city)?.scope, 'neighborhood')
  assert.equal(pickArea({ ...area, count: 2 }, city)?.scope, 'city')
  assert.equal(pickArea({ ...area, count: 2 }, { ...city, count: 9 }), null)
})

test('post has address headings, real numbers, nearby table and area links', () => {
  const post = buildJustSoldPost(sale, area, [{ street: '9 Elm St', beds: 3, baths: 2, sqft: 1400, soldPrice: 470_000, closedAt: new Date('2026-09-01T12:00:00Z') }], links)
  assert.match(post.title, /^Just Sold: 123 NW 5th Ave #4, Boca Raton for \$515,000$/)
  assert.match(post.content, /## 123 NW 5th Ave #4 sale details/)
  assert.match(post.content, /## How 123 NW 5th Ave #4 compares to Boca Pointe/)
  assert.match(post.content, /98\.1% of that/)
  assert.match(post.content, /First list price:\*\* \$549,000/)
  assert.match(post.content, /7\.3% above the Boca Pointe median/)
  assert.match(post.content, /faster than the typical 45 days/)
  assert.match(post.content, /\| 9 Elm St \| 3 \| 2 \| 1,400 \| \$470,000 \| September 2026 \|/)
  assert.match(post.content, /\(https:\/\/x\.com\/boca-raton\/boca-pointe\)/)
  assert.match(post.content, /listed by \[Pat Lee\]\(https:\/\/x\.com\/team\/pat-lee\)/)
  assert.ok(post.metaTitle.length <= 70)
  assert.ok(post.metaDescription.length <= 160)
})
