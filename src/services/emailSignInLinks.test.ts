import { test } from 'node:test'
import assert from 'node:assert/strict'
import { rewriteSiteLinks } from './emailSignInLinks.js'

const SITE = 'https://www.floridahomefinder.com'
const make = (p: string) => `${SITE}/api/auth/magic-link?token=T&next=${encodeURIComponent(p)}`

test('html: site hrefs sign in, keeping path and query', () => {
  const html = `<a href="${SITE}/homes/1-main-st?utm_medium=email&amp;le=abc">Home</a> <a href='${SITE}'>Site</a>`
  const out = rewriteSiteLinks(html, SITE, make, 'html')
  assert.ok(out.includes(`href="${SITE}/api/auth/magic-link?token=T&amp;next=${encodeURIComponent('/homes/1-main-st?utm_medium=email&le=abc')}"`))
  assert.ok(out.includes(`href='${SITE}/api/auth/magic-link?token=T&amp;next=%2F'`))
})

test('html: images, other sites, stop and unsubscribe links are left alone', () => {
  const html = [
    `<img src="${SITE}/backend/email-engagement/open/x">`,
    `<img src="${SITE}/logo.png">`,
    `<a href="https://google.com/x">g</a>`,
    `<a href="${SITE}/backend/saved-search-alerts/stop/t">stop</a>`,
    `<a href="${SITE}/home-value/unsubscribe?token=t">unsub</a>`,
    `<a href="${SITE}/api/auth/magic-link?token=old">old</a>`,
  ].join('')
  assert.equal(rewriteSiteLinks(html, SITE, make, 'html'), html)
})

test('text: bare site URLs sign in, stop links stay', () => {
  const text = `View: ${SITE}/search?city=Boca\nStop: ${SITE}/backend/saved-search-alerts/stop/t`
  const out = rewriteSiteLinks(text, SITE, make, 'text')
  assert.ok(out.includes(`View: ${make('/search?city=Boca')}`))
  assert.ok(out.includes(`Stop: ${SITE}/backend/saved-search-alerts/stop/t`))
})
