import { test } from 'node:test'
import assert from 'node:assert/strict'

import { buildTypePageRows, bulkTypePageUpdates, offTypeSlugs, parseTypePageEdit } from './cityTypePages.js'

test('an edit only touches the keys sent, and blank text goes back to automatic', () => {
  const r = parseTypePageEdit('pool-homes', { status: 'off', intro: ' Pools here are big. ', metaTitle: '  ' })
  assert.ok(r.ok)
  assert.deepEqual(r.update.$set, { 'typePages.pool-homes.off': true, 'typePages.pool-homes.intro': 'Pools here are big.' })
  assert.deepEqual(r.update.$unset, { 'typePages.pool-homes.metaTitle': 1 })
  const on = parseTypePageEdit('pool-homes', { status: 'on' })
  assert.ok(on.ok)
  assert.deepEqual(on.update.$unset, { 'typePages.pool-homes.off': 1 })
})

test('fair-housing words, bad slugs and empty edits are refused', () => {
  assert.equal(parseTypePageEdit('pool-homes', { intro: 'Great for families' }).ok, false)
  assert.equal(parseTypePageEdit('pool.homes', { status: 'on' }).ok, false)
  assert.equal(parseTypePageEdit('pool-homes', {}).ok, false)
  assert.equal(parseTypePageEdit('pool-homes', { status: 'maybe' }).ok, false)
})

test('bulk actions group into one update per city', () => {
  const byCity = bulkTypePageUpdates(
    [
      { city: 'weston', niche: 'condos' },
      { city: 'weston', niche: 'pool-homes' },
      { city: 'boca-raton', niche: 'condos' },
    ],
    'off',
  )
  assert.equal(byCity.size, 2)
  assert.deepEqual(byCity.get('weston')!.$set, { 'typePages.condos.off': true, 'typePages.pool-homes.off': true })
  const clear = bulkTypePageUpdates([{ city: 'weston', niche: 'condos' }], 'clear-text')
  assert.deepEqual(Object.keys(clear.get('weston')!.$unset).sort(), [
    'typePages.condos.intro',
    'typePages.condos.metaDescription',
    'typePages.condos.metaTitle',
  ])
})

test('rows say why a page is or is not in Google', () => {
  const rows = buildTypePageRows(
    [
      {
        slug: 'weston',
        name: 'Weston',
        county: 'Broward',
        subTypeCounts: { condos: 84, 'pool-homes': 3 },
        typePages: { townhomes: { off: true, intro: 'x' } },
      },
    ],
    [
      { slug: 'condos', label: 'Condos', filterType: 'condo', minListings: 5 },
      { slug: 'pool-homes', label: 'Pool Homes', filterType: 'residential', minListings: 5 },
      { slug: 'townhomes', label: 'Townhomes', filterType: 'residential', minListings: 5 },
    ],
  )
  assert.deepEqual(
    rows.map((r) => [r.niche, r.status, r.inGoogle, r.googleNote]),
    [
      ['condos', 'on', true, 'In Google'],
      ['pool-homes', 'on', false, 'Fewer than 5 homes'],
      ['townhomes', 'off', false, 'Turned off'],
    ],
  )
  assert.equal(rows[2]!.hasIntro, true)
  assert.deepEqual(offTypeSlugs({ townhomes: { off: true }, condos: {} }), ['townhomes'])
})

test('ZIP and school page settings use their own city doc field', () => {
  const zip = parseTypePageEdit('33067', { status: 'off', metaTitle: 'Homes in 33067' }, 'zipPages')
  assert.ok(zip.ok)
  if (zip.ok) assert.deepEqual(zip.update.$set, { 'zipPages.33067.off': true, 'zipPages.33067.metaTitle': 'Homes in 33067' })
  const byCity = bulkTypePageUpdates([{ city: 'parkland', niche: 'park-trails-elementary-school' }], 'off', 'schoolPages')
  assert.deepEqual(byCity.get('parkland')?.$set, { 'schoolPages.park-trails-elementary-school.off': true })
})
