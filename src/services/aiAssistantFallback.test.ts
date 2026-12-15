/**
 * Run: node --import tsx/esm --test src/services/aiAssistantFallback.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { fallbackAssistantReply } from './aiAssistantFallback.js'

describe('fallbackAssistantReply', () => {
  it('reports the match count when the search ran', () => {
    const msg = fallbackAssistantReply({ spanish: false, hasFilters: true, matchCount: 1234 })
    assert.match(msg, /1,234 homes match/)
  })

  it('never claims matches when there are none', () => {
    const msg = fallbackAssistantReply({ spanish: false, hasFilters: true, matchCount: 0 })
    assert.match(msg, /No homes match/)
  })

  it('does not invent a count when it is unknown', () => {
    const msg = fallbackAssistantReply({ spanish: false, hasFilters: true, matchCount: null })
    assert.doesNotMatch(msg, /\d/)
  })

  it('suggests an example search when nothing was searched', () => {
    const msg = fallbackAssistantReply({ spanish: false, hasFilters: false, matchCount: null })
    assert.match(msg, /Boca Raton/)
  })

  it('answers in Spanish for Spanish messages', () => {
    const msg = fallbackAssistantReply({ spanish: true, hasFilters: true, matchCount: 65 })
    assert.match(msg, /65 casas coinciden/)
  })
})
