import { test } from 'node:test'
import assert from 'node:assert/strict'
import { cleanPostHtml } from './blogImport.js'

test('keeps YouTube videos, links and images; drops scripts and handlers', () => {
  const out = cleanPostHtml(
    '<p onclick="x()">Hi <a href="/boca-raton">Boca</a></p>' +
      '<img src="https://res.cloudinary.com/a.jpg" alt="a">' +
      '<iframe src="https://www.youtube.com/embed/abc" width="560" allowfullscreen></iframe>' +
      '<script>alert(1)</script><iframe src="https://evil.example/x"></iframe>',
  )
  assert.match(out, /<a href="\/boca-raton">Boca<\/a>/)
  assert.match(out, /<img src="https:\/\/res\.cloudinary\.com\/a\.jpg" alt="a">/)
  assert.match(out, /<iframe src="https:\/\/www\.youtube\.com\/embed\/abc"/)
  assert.doesNotMatch(out, /onclick|alert|evil\.example/)
})
