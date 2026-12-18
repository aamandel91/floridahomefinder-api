import { test } from 'node:test'
import assert from 'node:assert/strict'

import { DEFAULT_SITE_PAGES } from '../config/sitePages/index.js'
import { mergeSitePages, normalizeSitePagePath, parseSitePageInput, sectionPages } from './sitePages.js'

test('paths: a section hub or one page under it, nothing else', () => {
  assert.equal(normalizeSitePagePath('/Mortgage/FHA-Loans-Florida/'), 'mortgage/fha-loans-florida')
  assert.equal(normalizeSitePagePath('mortgage'), 'mortgage')
  assert.equal(normalizeSitePagePath('mortgage/a/b'), null)
  assert.equal(normalizeSitePagePath('sell/cash-offer'), null)
  assert.equal(normalizeSitePagePath('mortgage/fha loans'), null)
  assert.equal(normalizeSitePagePath(undefined), null)
})

test('built-in pages: every one is valid, published, and only links to pages that exist', () => {
  const paths = new Set(DEFAULT_SITE_PAGES.map((p) => p.path))
  for (const page of DEFAULT_SITE_PAGES) {
    assert.equal(normalizeSitePagePath(page.path), page.path)
    assert.ok(parseSitePageInput(page).ok, page.path)
    assert.ok(page.published)
    // The page draws the H1 from the title; the text must not repeat it.
    assert.ok(!/^# /m.test(page.markdown), `${page.path} has an H1 in its text`)
    for (const [, href] of page.markdown.matchAll(/\]\((\/mortgage[^)]*)\)/g)) {
      assert.ok(paths.has(href.slice(1)), `${page.path} links to missing ${href}`)
    }
    // AgentLoft leftovers.
    assert.ok(!/form below|floridahomefinder\.com\/contact|Updated Daily/i.test(page.markdown), page.path)
  }
})

test('a saved page replaces the built-in one; deleting it brings the original back', () => {
  const saved = [
    { ...DEFAULT_SITE_PAGES[4], title: 'FHA Loans, edited' },
    { ...DEFAULT_SITE_PAGES[4], path: 'mortgage/jumbo-loans-florida', title: 'Jumbo Loans', order: 70 },
  ]
  const merged = mergeSitePages(DEFAULT_SITE_PAGES, saved)
  const fha = merged.find((p) => p.path === DEFAULT_SITE_PAGES[4].path)!
  assert.equal(fha.title, 'FHA Loans, edited')
  assert.equal(fha.customized, true)
  assert.equal(fha.builtIn, true)
  const jumbo = merged.at(-1)!
  assert.equal(jumbo.path, 'mortgage/jumbo-loans-florida')
  assert.equal(jumbo.builtIn, false)
  assert.equal(mergeSitePages(DEFAULT_SITE_PAGES, []).find((p) => p.path === fha.path)!.customized, false)
})

test('section lists leave out the hub, drafts and the text', () => {
  const merged = mergeSitePages(DEFAULT_SITE_PAGES, [{ ...DEFAULT_SITE_PAGES[5], published: false }])
  const list = sectionPages(merged, 'mortgage')
  assert.ok(!list.some((p) => p.path === 'mortgage'))
  assert.ok(!list.some((p) => p.path === DEFAULT_SITE_PAGES[5].path))
  assert.ok(!('markdown' in list[0]))
  assert.deepEqual(
    list.map((p) => p.order),
    [...list.map((p) => p.order)].sort((a, b) => a - b),
  )
})

test('bad input is refused with a plain message', () => {
  const r = parseSitePageInput({ path: 'blog/x', title: 'Hello' })
  assert.equal(r.ok, false)
  assert.equal(parseSitePageInput({ path: 'mortgage/x', title: 'Hi', widget: 'chart' }).ok, false)
  const ok = parseSitePageInput({ path: '/mortgage/Jumbo-Loans', title: 'Jumbo Loans' })
  assert.ok(ok.ok && ok.page.path === 'mortgage/jumbo-loans' && ok.page.widget === 'none')
})
