import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bucketsAt, cleanQuery, isMlsValueField, sortValues } from './mlsValueFields.js'
import { addressLine, splitStreetLine } from './homeValueAddress.js'
import { mlsCriteriaOptions } from './mlsCriteria.js'

test('bucketsAt reads nested Repliers aggregates and drops empty values', () => {
  const agg = { address: { city: { 'Boca Raton': 12, '': 3, null: 2, Weston: 0 } } }
  assert.deepEqual(bucketsAt(agg, 'address.city'), [{ value: 'Boca Raton', count: 12 }])
  assert.deepEqual(bucketsAt(agg, 'raw.MLSAreaMajor'), [])
})

test('sortValues is A-Z, case-insensitive, numbers in order', () => {
  const out = sortValues([
    { value: 'weston', count: 1 },
    { value: 'Boca Raton', count: 1 },
    { value: '3310', count: 1 },
    { value: '33009', count: 1 },
  ]).map((v) => v.value)
  assert.deepEqual(out, ['3310', '33009', 'Boca Raton', 'weston'])
})

test('cleanQuery strips characters a contains: value cannot carry', () => {
  assert.equal(cleanQuery('  Boca, West!! '), 'Boca West')
  assert.equal(cleanQuery(42), '')
})

test('isMlsValueField accepts only known fields', () => {
  assert.equal(isMlsValueField('city'), true)
  assert.equal(isMlsValueField('toString'), false)
  assert.equal(isMlsValueField('constructor'), false)
})

test('splitStreetLine and addressLine', () => {
  assert.deepEqual(splitStreetLine('123 NW 5th Ave'), { streetNumber: '123', streetName: 'NW 5th Ave' })
  assert.equal(
    addressLine({ streetNumber: '123', streetName: 'NW 5th Ave', unitNumber: '4', city: 'Boca Raton', zip: '33431' }),
    '123 NW 5th Ave #4, Boca Raton, FL 33431',
  )
})

test('agent form options are A-Z (statuses keep life-cycle order)', () => {
  const o = mlsCriteriaOptions()
  const isAz = (list: string[]) =>
    list.every((v, i) => i === 0 || list[i - 1]!.localeCompare(v, 'en', { numeric: true, sensitivity: 'base' }) <= 0)
  assert.ok(isAz(o.subTypes.map((s) => s.label)))
  assert.ok(isAz(o.featureGroups.map((g) => g.label)))
  for (const g of o.featureGroups) assert.ok(isAz(g.options.map((x) => x.label)), g.label)
  assert.ok(isAz(o.counties))
  assert.equal(o.statuses[0], 'Coming Soon')
})
