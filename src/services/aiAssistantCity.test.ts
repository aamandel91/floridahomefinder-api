/**
 * Run: node --import tsx/esm --test src/services/aiAssistantCity.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { applyPromptCity, citiesInPrompt } from './aiAssistantCity.js'

describe('citiesInPrompt', () => {
  it('finds the city Repliers dropped', () => {
    assert.deepEqual(citiesInPrompt('3 bed house in Weston with a pool under 900k'), ['Weston'])
    assert.deepEqual(citiesInPrompt('3 bedroom condo in Boca Raton under 600k'), ['Boca Raton'])
  })

  it('prefers the longer name and does not double-match', () => {
    assert.deepEqual(citiesInPrompt('homes in West Palm Beach'), ['West Palm Beach'])
    assert.deepEqual(citiesInPrompt('condos in Miami Beach'), ['Miami Beach'])
    assert.deepEqual(citiesInPrompt('Palm Beach Gardens townhomes'), ['Palm Beach Gardens'])
  })

  it('uses the MLS spelling and common short names', () => {
    assert.deepEqual(citiesInPrompt('houses in Port St. Lucie'), ['Port St Lucie'])
    assert.deepEqual(citiesInPrompt('PSL homes with a pool'), ['Port St Lucie'])
    assert.deepEqual(citiesInPrompt('condos in Boca'), ['Boca Raton'])
    assert.deepEqual(citiesInPrompt('Ft. Lauderdale waterfront'), ['Fort Lauderdale'])
  })

  it('returns several cities', () => {
    assert.deepEqual(citiesInPrompt('Boca Raton or Delray Beach under 1m').sort(), [
      'Boca Raton',
      'Delray Beach',
    ])
  })

  it('ignores everyday words unless they follow in/near', () => {
    assert.deepEqual(citiesInPrompt('house with plantation shutters'), [])
    assert.deepEqual(citiesInPrompt('homestead exemption'), [])
    assert.deepEqual(citiesInPrompt('townhouse in Plantation'), ['Plantation'])
    assert.deepEqual(citiesInPrompt('casas en Sunrise con piscina'), ['Sunrise'])
  })

  it('skips active-market names the MLS has no listings under', () => {
    assert.deepEqual(citiesInPrompt('condos in Brickell'), [])
  })
})

describe('applyPromptCity', () => {
  it('adds city when Repliers gave no location', () => {
    assert.deepEqual(applyPromptCity({ type: 'sale' }, ['homes in Weston']), {
      type: 'sale',
      city: 'Weston',
    })
  })

  it('keeps a location Repliers did return', () => {
    const near = { lat: '26.1', long: '-80.1', radius: '2' }
    assert.deepEqual(applyPromptCity(near, ['condos in Fort Lauderdale near the beach']), near)
    const city = { city: 'Davie' }
    assert.deepEqual(applyPromptCity(city, ['homes in Weston']), city)
  })

  it('falls back to an earlier message on a follow-up', () => {
    assert.deepEqual(
      applyPromptCity({ minBaths: '2' }, ['also at least 2 bathrooms', '3 beds in Parkland']),
      { minBaths: '2', city: 'Parkland' },
    )
  })

  it('leaves params alone when no city is named', () => {
    assert.deepEqual(applyPromptCity({ type: 'sale' }, ['3 bed with a pool']), { type: 'sale' })
  })
})
