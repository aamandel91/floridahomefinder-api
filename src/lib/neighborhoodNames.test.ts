import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  isNonNeighborhoodName,
  neighborhoodBaseName,
  neighborhoodSlug,
  suggestNeighborhoodGroups,
} from './neighborhoodNames.js'

function groupOf(groups: { label: string; raw: string[] }[], raw: string) {
  return groups.find((g) => g.raw.includes(raw))
}

test('unit, section and condo numbers fold into one neighborhood', () => {
  const groups = suggestNeighborhoodGroups([
    'Boca Raton Square Unit 8',
    'Boca Raton Square Unit 19',
    'Boca Teeca Condo 2',
    'Boca Teeca Condo 9',
    'Boca Teeca Condo 10',
    'Whisper Walk',
    'Whisper Walk Sec C Condo',
    'Whisper Walk Sec E Condo',
  ])
  assert.deepEqual(groupOf(groups, 'Boca Raton Square Unit 8')?.raw.sort(), ['Boca Raton Square Unit 19', 'Boca Raton Square Unit 8'])
  assert.equal(groupOf(groups, 'Boca Raton Square Unit 8')?.label, 'Boca Raton Square')
  assert.equal(groupOf(groups, 'Boca Teeca Condo 10')?.raw.length, 3)
  assert.equal(groupOf(groups, 'Whisper Walk Sec E Condo')?.label, 'Whisper Walk')
  assert.equal(groupOf(groups, 'Whisper Walk')?.raw.length, 3)
})

test('MLS names cut at 25 characters join the full name, labelled with the full name', () => {
  const groups = suggestNeighborhoodGroups(['Fanshaw At Century Villag', 'Fanshaw At Century Village'])
  assert.equal(groups.length, 1)
  assert.equal(groups[0]!.label, 'Fanshaw At Century Village')
})

test('different neighborhoods stay apart', () => {
  const groups = suggestNeighborhoodGroups(['Fanshaw At Century Village', 'Preston At Century Village', 'Century Village'])
  assert.equal(groups.length, 3)
})

test('plat codes are not neighborhoods', () => {
  assert.equal(isNonNeighborhoodName('Palm Bch 4180;4190;4240;4250'), true)
  assert.equal(isNonNeighborhoodName('Whisper Walk'), false)
  assert.equal(groupOf(suggestNeighborhoodGroups(['Palm Bch 4180;4190;4240']), 'Palm Bch 4180;4190;4240'), undefined)
})

test('base name and slug', () => {
  assert.equal(neighborhoodBaseName('Village At Boca Rio Ph-2'), 'Village At Boca Rio')
  assert.equal(neighborhoodSlug('Boca Raton Square'), 'boca-raton-square')
})
