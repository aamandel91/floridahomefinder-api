import './reverseProspecting.env.js'
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { buildHomeValueEmailHtml } from './homeValueEmail.js'

const base = {
  toEmail: 'a@example.com',
  propertyAddress: '1 Main St, Boca Raton, FL 33432',
  value: 750_000,
  low: 700_000,
  high: 800_000,
  comparables: [],
  unsubscribeUrl: 'https://example.com/u',
}

describe('home value email buyers line', () => {
  it('shows 3+ buyers', () => {
    const { html, text } = buildHomeValueEmailHtml({ ...base, buyers: 12 })
    assert.match(html, /looking for a home like yours/)
    assert.match(text, /12 buyers on .* are looking for a home like yours/)
  })
  it('leaves it out under 3', () => {
    const { html } = buildHomeValueEmailHtml({ ...base, buyers: 2 })
    assert.doesNotMatch(html, /looking for a home like yours/)
  })
})
