import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanTags, normalizePagePath, tagsForPath, type PageTagRule } from './pageLeadTags.js'

const rules: PageTagRule[] = [
  { kind: 'city', key: 'weston', tags: ['Weston Buyer'] },
  { kind: 'niche', key: 'pool-homes', tags: ['Pool Buyer'] },
  { kind: 'neighborhood', key: 'weston/savanna', tags: ['Savanna'] },
  { kind: 'shul', key: 'young-israel-of-boca-raton', tags: ['Walk to Shul', 'YI Boca'] },
  { kind: 'path', key: '/sell', tags: ['Seller Page'] },
]

test('normalizePagePath strips host, query, hash, case and trailing slash', () => {
  assert.equal(normalizePagePath('https://www.floridahomefinder.com/Weston/?utm_source=x#top'), '/weston')
  assert.equal(normalizePagePath('/'), '/')
  assert.equal(normalizePagePath('weston'), null)
  assert.equal(normalizePagePath(''), null)
  assert.equal(normalizePagePath(undefined), null)
})

test('city tags cover the city page and pages under it only', () => {
  assert.deepEqual(tagsForPath(rules, '/weston'), ['Weston Buyer'])
  assert.deepEqual(tagsForPath(rules, '/weston/33326'), ['Weston Buyer'])
  assert.deepEqual(tagsForPath(rules, '/westonia'), [])
})

test('city + niche + neighborhood tags stack', () => {
  assert.deepEqual(tagsForPath(rules, '/weston/pool-homes'), ['Weston Buyer', 'Pool Buyer'])
  assert.deepEqual(tagsForPath(rules, '/weston/savanna'), ['Weston Buyer', 'Savanna'])
  assert.deepEqual(tagsForPath(rules, '/boca-raton/pool-homes'), ['Pool Buyer'])
  assert.deepEqual(tagsForPath(rules, '/pool-homes'), ['Pool Buyer'])
})

test('walk to shul tags match the public and internal URL', () => {
  assert.deepEqual(tagsForPath(rules, '/homes-near-young-israel-of-boca-raton'), ['Walk to Shul', 'YI Boca'])
  assert.deepEqual(tagsForPath(rules, '/walk-to-shul/young-israel-of-boca-raton'), ['Walk to Shul', 'YI Boca'])
  assert.deepEqual(tagsForPath(rules, '/homes-near-young-israel-of-boca-raton-east'), [])
})

test('web address rules cover the page and pages under it, never the whole site', () => {
  assert.deepEqual(tagsForPath(rules, '/sell'), ['Seller Page'])
  assert.deepEqual(tagsForPath(rules, '/sell/cash-offer'), ['Seller Page'])
  assert.deepEqual(tagsForPath(rules, '/seller'), [])
  assert.deepEqual(tagsForPath([{ kind: 'path', key: '/', tags: ['All'] }], '/weston'), [])
})

test('duplicate tags across rules are sent once', () => {
  const dup: PageTagRule[] = [
    { kind: 'city', key: 'weston', tags: ['Weston'] },
    { kind: 'path', key: '/weston', tags: ['weston', 'Landing'] },
  ]
  assert.deepEqual(tagsForPath(dup, '/weston'), ['Weston', 'Landing'])
})

test('cleanTags trims, de-dupes, caps count and length', () => {
  assert.deepEqual(cleanTags([' A ', 'a', '', 5, 'B']), ['A', 'B'])
  assert.equal(cleanTags(Array.from({ length: 20 }, (_, i) => `t${i}`)).length, 10)
  assert.equal(cleanTags(['x'.repeat(100)])[0]?.length, 60)
  assert.deepEqual(cleanTags('nope'), [])
})
