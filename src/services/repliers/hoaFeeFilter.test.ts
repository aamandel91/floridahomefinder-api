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

test('a monthly cap unions no-fee homes and each fee frequency', () => {
  const { params, queries } = applyHoaFeeFilter({
    maxMaintenanceFee: '300',
    city: 'Boca Raton',
  })
  assert.deepEqual(params, { city: 'Boca Raton' })
  assert.deepEqual(queries, [
    { maxMaintenanceFee: 0 },
    {
      maxMaintenanceFee: 300,
      'raw.AssociationFeeFrequency': [
        'not:Quarterly',
        'not:SemiAnnually',
        'not:Annually',
      ],
    },
    { maxMaintenanceFee: 900, 'raw.AssociationFeeFrequency': 'Quarterly' },
    { maxMaintenanceFee: 1800, 'raw.AssociationFeeFrequency': 'SemiAnnually' },
    { maxMaintenanceFee: 3600, 'raw.AssociationFeeFrequency': 'Annually' },
  ])
})

test('multiplies with queries another filter already bundled', () => {
  const { queries } = applyHoaFeeFilter({ maxMaintenanceFee: 100 }, [
    { amenities: ['Boat Dock'] },
    { amenities: ['Marina'] },
  ])
  assert.equal(queries?.length, 10)
  assert.deepEqual(queries?.[0], { amenities: ['Boat Dock'], maxMaintenanceFee: 0 })
  assert.deepEqual(queries?.[9], {
    amenities: ['Marina'],
    maxMaintenanceFee: 1200,
    'raw.AssociationFeeFrequency': 'Annually',
  })
})
