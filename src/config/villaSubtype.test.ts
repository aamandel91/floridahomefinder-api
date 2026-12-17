import { test } from 'node:test'
import assert from 'node:assert/strict'
import { applyVillaStyle, applyVillaSubtypeFilter } from './villaSubtype.js'

test('single family leaves out MLS villas filed as single family', () => {
  const p: Record<string, unknown> = { style: ['Single Family Residence', 'not:Timeshare'] }
  applyVillaSubtypeFilter(p)
  assert.deepEqual(p['style'], ['Single Family Residence', 'not:Timeshare'])
  assert.deepEqual(p['raw.PropertySubType'], ['not:Villa'])
})

test('villa takes in MLS villas filed as single family', () => {
  const p: Record<string, unknown> = { style: ['Villa', 'Condominium'] }
  applyVillaSubtypeFilter(p)
  assert.deepEqual(p['style'], ['Villa', 'Condominium', 'Single Family Residence'])
  assert.deepEqual(p['raw.PropertySubType'], ['not:SingleFamilyResidence'])
})

test('both, neither, or named subtypes: no change', () => {
  for (const style of [['Single Family Residence', 'Villa'], ['Condominium'], [], undefined]) {
    const p: Record<string, unknown> = style ? { style } : {}
    applyVillaSubtypeFilter(p)
    assert.equal(p['raw.PropertySubType'], undefined)
  }
  const widget: Record<string, unknown> = { style: 'Single Family Residence', 'raw.PropertySubType': ['Villa'] }
  applyVillaSubtypeFilter(widget)
  assert.deepEqual(widget['raw.PropertySubType'], ['Villa'])
})

test('running twice changes nothing more', () => {
  const p: Record<string, unknown> = { style: ['Villa'] }
  applyVillaSubtypeFilter(p)
  applyVillaSubtypeFilter(p)
  assert.deepEqual(p['style'], ['Villa', 'Single Family Residence'])
  assert.deepEqual(p['raw.PropertySubType'], ['not:SingleFamilyResidence'])
})

test('listings show the MLS villa label', () => {
  const villa = applyVillaStyle({ details: { style: 'Single Family Residence' }, raw: { PropertySubType: 'Villa' } })
  assert.equal(villa.details.style, 'Villa')
  const house = applyVillaStyle({ details: { style: 'Single Family Residence' }, raw: { PropertySubType: 'SingleFamilyResidence' } })
  assert.equal(house.details.style, 'Single Family Residence')
  const scrubbed = applyVillaStyle({ details: { style: 'Single Family Residence' }, mlsExtras: { PropertySubType: 'Villa' } })
  assert.equal(scrubbed.details.style, 'Villa')
})
