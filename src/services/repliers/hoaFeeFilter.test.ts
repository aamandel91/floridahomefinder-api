import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyHoaFeeFilter } from './hoaFeeFilter.js'

test('leaves searches without an HOA cap alone', () => {
  const params = { city: 'Boca Raton' }
  assert.deepEqual(applyHoaFeeFilter(params), { params })
})

test('No HOA keeps maxMaintenanceFee=0 and drops homes flagged with an HOA', () => {
  const { params, queries } = applyHoaFeeFilter({ maxMaintenanceFee: 0 })
  assert.deepEqual(params, {
    maxMaintenanceFee: 0,
    'raw.AssociationYN': 'not:true',
  })
  assert.equal(queries, undefined)
  // An explicit flag (niche pages) wins.
  assert.equal(
    applyHoaFeeFilter({ maxMaintenanceFee: '0', 'raw.AssociationYN': 'false' })
      .params['raw.AssociationYN'],
    'false',
  )
})

test('a monthly cap is a no-fee search plus a fee union per frequency', () => {
  const { params, queries, noFee } = applyHoaFeeFilter({
    maxMaintenanceFee: '300',
    city: 'Boca Raton',
  })
  assert.deepEqual(params, { city: 'Boca Raton' })
  assert.deepEqual(queries, [
    {
      minMaintenanceFee: 1,
      maxMaintenanceFee: 300,
      'raw.AssociationFeeFrequency': [
        'not:Quarterly',
        'not:SemiAnnually',
        'not:Annually',
      ],
    },
    { minMaintenanceFee: 1, maxMaintenanceFee: 900, 'raw.AssociationFeeFrequency': 'Quarterly' },
    { minMaintenanceFee: 1, maxMaintenanceFee: 1800, 'raw.AssociationFeeFrequency': 'SemiAnnually' },
    { minMaintenanceFee: 1, maxMaintenanceFee: 3600, 'raw.AssociationFeeFrequency': 'Annually' },
  ])
  // Top-level maxMaintenanceFee=0 is the only Repliers filter that matches a
  // missing fee; inside `queries` it matches only an explicit 0.
  assert.deepEqual(noFee, {
    params: {
      city: 'Boca Raton',
      maxMaintenanceFee: 0,
      'raw.AssociationYN': 'not:true',
    },
  })
})

test('multiplies with queries another filter already bundled', () => {
  const { queries, noFee } = applyHoaFeeFilter({ maxMaintenanceFee: 100 }, [
    { amenities: ['Boat Dock'] },
    { amenities: ['Marina'] },
  ])
  assert.equal(queries?.length, 8)
  assert.deepEqual(queries?.[7], {
    amenities: ['Marina'],
    minMaintenanceFee: 1,
    maxMaintenanceFee: 1200,
    'raw.AssociationFeeFrequency': 'Annually',
  })
  assert.deepEqual(noFee?.queries, [
    { amenities: ['Boat Dock'] },
    { amenities: ['Marina'] },
  ])
})
