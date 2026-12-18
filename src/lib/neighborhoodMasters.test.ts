import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { findMasters } from './neighborhoodMasters.js'

const PLACES = ['Parkland', 'Coral Springs', 'Wellington', 'Boca Raton', 'Weston', 'Palm Beach', 'Broward']

/** Real MLS spellings (live, 2026-12-18): name → homes. Returns name → master name. */
function run(names: Record<string, number>): Record<string, string> {
  const items = Object.entries(names).map(([name, homes]) => ({ id: name, name, mlsNames: [name], homes }))
  const { masterOf, newMasters } = findMasters(items, PLACES)
  return Object.fromEntries([...masterOf].map(([id, m]) => [id, newMasters.get(m) ?? m]))
}

describe('findMasters', () => {
  it('folds Heron Bay sub neighborhoods into Heron Bay', () => {
    const m = run({
      'Heron Bay': 94,
      'Heron Bay Central': 17,
      'Heron Bay - Osprey Lake': 2,
      'Cypress Pointe I At Heron Bay': 2,
      'Cypress Pointe Iv At Hero': 2,
      'Cypress Pointe': 1,
      'Meadowbrook/Heron Bay': 1,
      'Sawgrass Bay In Heron Bay': 1,
      'The Reserves Of Heron Bay': 1,
    })
    for (const sub of Object.keys(m)) assert.equal(m[sub], 'Heron Bay', sub)
    assert.equal(Object.keys(m).length, 8)
  })

  it('finds MiraLago from "X At Miralago", and Cascata alone follows', () => {
    const m = run({
      Miralago: 20,
      'Mira Lago': 1,
      'Cascata At Miralago': 11,
      Cascata: 10,
      'Town Parc At Miralago': 8,
      'Chateau At Miralago': 1,
    })
    assert.deepEqual(new Set(Object.values(m)), new Set(['Miralago']))
    assert.equal(Object.keys(m).length, 5)
  })

  it('never uses a city as the master, and keeps same-name spellings together', () => {
    const m = run({ 'Mayfair At Parkland': 16, Mayfair: 1, 'The Falls At Parkland': 15, 'Falls At Parkland': 6, Parkland: 3 })
    assert.equal(m['Mayfair'], 'Mayfair At Parkland')
    assert.equal(m['Falls At Parkland'], 'The Falls At Parkland')
    assert.equal(m['Parkland'], undefined)
    assert.equal(Object.values(m).includes('Parkland'), false)
  })

  it('takes section words off a one-word master but not real words', () => {
    const m = run({ Terramar: 10, 'Terramar One': 14, 'Cypress Cay': 7, Cypress: 3, 'Eagle Trace': 23, 'Eagle Trace Estates': 2 })
    assert.equal(m['Terramar One'], 'Terramar')
    assert.equal(m['Cypress Cay'], undefined)
    assert.equal(m['Eagle Trace Estates'], 'Eagle Trace')
  })

  it('makes a new master from a name inside several others', () => {
    const m = run({
      'Catalina / Polo Club': 4,
      'Coquina / Polo Club': 3,
      'Huntington / Polo Club': 6,
      'Lakefield Of The Landings At Wellington': 3,
      'Binks Forest Of The Landings At Wellington': 4,
      'Wellington Aero Club Of The Landings At Wellington': 2,
    })
    assert.equal(m['Catalina / Polo Club'], 'Polo Club')
    assert.equal(m['Huntington / Polo Club'], 'Polo Club')
    assert.equal(m['Lakefield Of The Landings At Wellington'], 'The Landings at Wellington')
  })

  it('does not make a master from a generic word or a cut-off city', () => {
    const m = run({
      'Meadowland Cove 01 Wellin': 1,
      'Meadowland Cove 1 Of Wellington': 2,
      'Channing Villas Of Wellington': 3,
      'Georgian Courts At Wellington': 2,
      'Courtyard Homes At The Grove': 1,
    })
    assert.equal(Object.values(m).some((v) => /wellin|grove/i.test(v) && !/meadowland/i.test(v)), false)
  })

  it('a known part beats an unknown tail: Kings Isle (Isle Of Tuscany)', () => {
    const m = run({ 'Kings Isle': 98, 'Kings Isle (Isle Of Tuscany)': 3, 'Kings Isle (Isle Of Capri)': 2, 'Isle Of Tuscany': 1 })
    assert.equal(m['Kings Isle (Isle Of Tuscany)'], 'Kings Isle')
    assert.equal(m['Kings Isle (Isle Of Capri)'], 'Kings Isle')
  })
})
