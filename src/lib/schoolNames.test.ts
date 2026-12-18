import { test } from 'node:test'
import assert from 'node:assert/strict'
import { levelFromName, schoolDisplayName, schoolKey, schoolSlug, shortKeyMerges } from './schoolNames.js'

test('schoolKey: spellings of one school share a key (real MLS values)', () => {
  const same = (names: string[]) => assert.equal(new Set(names.map(schoolKey)).size, 1, names.join(' | '))
  same(['park trails', 'Park Trails', 'Park Trails Elem', 'PARK TRAILS ELEMENTARY'])
  same(['coral springs', 'Coral Spg Middle', 'coral springs middle'])
  same(['sawgrass springs', 'sawgrass spgs'])
  same(['ramblewood', 'ramblewood middle', 'ramblewood elem'])
  same(['Olympic Heights', 'Olympic Heights Community High'])
  same(['Boca Raton', 'Boca Raton Community', 'boca raton community'])
  same(['J. P. Taravella', 'Taravella'])
  same(['William T. Dwyer', 'William T Dwyer'])
  same(['whispering pines (palm beach)', 'whispering pines'])
  same(['Coral Glades', 'Coral Glades High'])
})

test('schoolKey: different schools stay apart, junk is empty', () => {
  assert.notEqual(schoolKey('West Boca Raton'), schoolKey('Boca Raton'))
  assert.notEqual(schoolKey('North Palm Beach'), schoolKey('Palm Beach Gardens'))
  assert.equal(schoolKey('Other'), '')
  assert.equal(schoolKey('N/A'), '')
  assert.equal(schoolKey('verde k-8'), 'verde k8')
})

test('shortKeyMerges: "stoneman douglas" joins "marjory stoneman douglas", directions stay apart', () => {
  const m = shortKeyMerges([schoolKey('Marjory Stoneman Douglas'), schoolKey('Stoneman;Dougls'), 'boca raton', 'west boca raton'])
  assert.equal(m.get('stoneman douglas'), 'marjory stoneman douglas')
  assert.equal(m.has('boca raton'), false)
})

test('schoolDisplayName prefers capitals, drops county tags, adds the level', () => {
  assert.equal(schoolDisplayName([{ name: 'park trails', count: 84 }], 'elementary'), 'Park Trails Elementary School')
  assert.equal(
    schoolDisplayName([{ name: 'Marjory Stoneman Douglas', count: 156 }, { name: 'Stoneman;Dougls', count: 2 }], 'high'),
    'Marjory Stoneman Douglas High School',
  )
  assert.equal(schoolDisplayName([{ name: 'calusa (palm beach)', count: 155 }, { name: 'calusa', count: 6 }], 'elementary'), 'Calusa Elementary School')
  assert.equal(schoolDisplayName([{ name: 'Coral Glades High', count: 65 }], 'high'), 'Coral Glades High School')
  assert.equal(schoolDisplayName([{ name: 'coral spg middle', count: 44 }], 'middle'), 'Coral Springs Middle School')
  assert.equal(schoolDisplayName([{ name: 'j. c. mitchell', count: 211 }], 'elementary'), 'J. C. Mitchell Elementary School')
  assert.equal(schoolDisplayName([{ name: 'verde k-8', count: 123 }], 'elementary'), 'Verde K-8 School')
  assert.equal(schoolDisplayName([{ name: 'Olympic Heights Community High', count: 22 }, { name: 'Olympic Heights', count: 427 }], 'high'), 'Olympic Heights High School')
})

test('schoolSlug and levelFromName', () => {
  assert.equal(schoolSlug('J. C. Mitchell Elementary School'), 'j-c-mitchell-elementary-school')
  assert.equal(levelFromName('Westglades Middle School'), 'middle')
  assert.equal(levelFromName('Marjory Stoneman Douglas High School'), 'high')
  assert.equal(levelFromName('Park Trails Elementary School'), 'elementary')
})

test('reversed names, PK-8 and abbreviations', () => {
  assert.equal(schoolKey('Anderson; Boyd'), schoolKey('Boyd H. Anderson'))
  assert.equal(schoolKey('bethune; mary m.'), schoolKey('Mary M Bethune Elementary School'))
  assert.equal(schoolKey('coconut crk elem'), schoolKey('coconut creek'))
  assert.equal(schoolKey('annabel c. perry pk-8'), 'annabel perry pk8')
  assert.equal(schoolDisplayName([{ name: 'annabel c. perry pk-8', count: 11 }], 'elementary'), 'Annabel C. Perry PK-8 School')
  assert.equal(schoolDisplayName([{ name: 'coconut crk elem', count: 73 }], 'elementary'), 'Coconut Creek Elementary School')
})
