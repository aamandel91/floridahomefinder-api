import './reverseProspecting.env.js'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { groupSchoolCounts, isNonPublicSchool, liveByMatch, qualifies, type SchoolCount } from './schoolZonePages.js'
import { schoolKey } from '../lib/schoolNames.js'

const row = (cityName: string, level: SchoolCount['level'], name: string, active: number, sold: number, county = 'Broward'): SchoolCount => ({
  cityName,
  county,
  level,
  name,
  active,
  sold,
})

test('spellings of one school group across cities; short forms join; counts add up', () => {
  const groups = groupSchoolCounts([
    row('Parkland', 'high', 'Marjory Stoneman Douglas', 156, 400),
    row('Parkland', 'high', 'Stoneman;Dougls', 2, 3),
    row('Coral Springs', 'high', 'Marjory Stoneman Douglas', 57, 120),
    row('Parkland', 'elementary', 'park trails', 84, 200),
    row('Parkland', 'elementary', 'Park Trails Elem', 1, 2),
    row('Boca Raton', 'high', 'Boca Raton', 724, 900, 'Palm Beach'),
    row('Boca Raton', 'high', 'West Boca Raton', 65, 90, 'Palm Beach'),
    row('Parkland', 'elementary', 'Other', 3, 3),
  ])
  const msd = groups.find((g) => g.key === 'Broward|high|marjory stoneman douglas')!
  assert.equal(msd.active, 215)
  assert.equal(msd.sold, 523)
  assert.deepEqual([...msd.cities.keys()].sort(), ['Coral Springs', 'Parkland'])
  assert.deepEqual(msd.alsoKeys, ['Broward|high|stoneman douglas'])
  const pt = groups.find((g) => g.key === 'Broward|elementary|park trails')!
  assert.equal(pt.spellings.size, 2)
  assert.ok(groups.find((g) => g.key === 'Palm Beach|high|west boca raton'))
  assert.ok(!groups.some((g) => g.key.endsWith('|other')))
  assert.equal(groups.length, 4)
})

test('a school in the LiveBy index keeps that page (same URL)', () => {
  assert.deepEqual(
    (({ citySlug, slug }) => ({ citySlug, slug }))(liveByMatch({ key: 'Broward|high|marjory stoneman douglas', county: 'Broward', level: 'high' })!),
    { citySlug: 'parkland', slug: 'marjory-stoneman-douglas-high-school' },
  )
  assert.equal(liveByMatch({ key: 'Broward|elementary|park trails', county: 'Broward', level: 'elementary' })?.slug, 'park-trails-elementary-school')
  // Same words in another county is another school.
  assert.equal(liveByMatch({ key: 'Palm Beach|elementary|park trails', county: 'Palm Beach', level: 'elementary' }), null)
})

test('page floors: 3 homes for a known school, 10 for an MLS-only name', () => {
  assert.equal(qualifies(1, 2, true), true)
  assert.equal(qualifies(1, 1, true), false)
  assert.equal(qualifies(2, 7, false), false)
  assert.equal(qualifies(0, 10, false), true)
})

test('public schools only: no zone page for a charter or private school (Andy 2026-12-19)', () => {
  const group = (county: string, level: SchoolCount['level'], name: string) => ({
    key: `${county}|${level}|${schoolKey(name)}`,
    county,
    level,
    spellings: new Map([[name, 5]]),
  })
  // LiveBy says charter / private.
  assert.equal(isNonPublicSchool(group('Broward', 'high', 'Coral Springs Charter School')), true)
  assert.equal(isNonPublicSchool(group('Broward', 'high', 'Pine Crest School')), true)
  assert.equal(liveByMatch(group('Broward', 'high', 'Pine Crest School')), null)
  // MLS-only name that says charter.
  assert.equal(isNonPublicSchool(group('Palm Beach', 'elementary', 'Palm Beach Maritime Charter')), true)
  // Public schools, and MLS-only names that are not known charters, keep their pages.
  assert.equal(isNonPublicSchool(group('Broward', 'high', 'Marjory Stoneman Douglas')), false)
  assert.equal(isNonPublicSchool(group('Broward', 'elementary', 'park trails')), false)
  assert.equal(isNonPublicSchool(group('Broward', 'elementary', 'Some New Elementary')), false)
})
