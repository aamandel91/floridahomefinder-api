/**
 * Run: node --import tsx/esm --test src/services/aiAssistantLanguage.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { looksSpanish } from './aiAssistantLanguage.js'

describe('looksSpanish', () => {
  it('spots Spanish messages', () => {
    assert.equal(looksSpanish('Busco casa con piscina en Weston'), true)
    assert.equal(looksSpanish('apartamento en Miami menos de 500 mil'), true)
    assert.equal(looksSpanish('¿Tienen condominios en Aventura?'), true)
  })

  it('leaves English messages alone', () => {
    assert.equal(looksSpanish('3 bed pool home in Boca under 700k'), false)
    assert.equal(looksSpanish('Casa Del Mar condo'), false)
    assert.equal(looksSpanish('homes in La Gorce'), false)
  })
})
