import assert from 'node:assert/strict'
import { describe, it } from 'node:test'

import { dropPrivateAggregates, isPrivateRawKey } from './privateAggregates.js'

describe('dropPrivateAggregates', () => {
  it('drops private raw aggregates and keeps public ones', () => {
    const p: Record<string, unknown> = {
      aggregates:
        'raw.PrivateRemarks,raw.ShowingInstructions,raw.OwnerName,raw.ListAgentDirectPhone,raw.CoListAgentEmail,address.city,raw.Furnished,raw.CustomProperty_CustomFields_RentalInformationJanuary,raw.PropertyType',
    }
    dropPrivateAggregates(p)
    assert.equal(
      p['aggregates'],
      'address.city,raw.Furnished,raw.CustomProperty_CustomFields_RentalInformationJanuary,raw.PropertyType',
    )
  })

  it('keeps allowlisted keys whose names look private', () => {
    for (const k of ['OwnerPays', 'TenantPays', 'SecurityFeatures', 'AccessibilityFeatures']) {
      assert.equal(isPrivateRawKey(k), false, k)
    }
  })

  it('handles arrays, bare raw and searchFields', () => {
    const p: Record<string, unknown> = {
      aggregates: ['raw', 'raw.PrivateRemarks'],
      searchFields: 'details.description,raw.PrivateRemarks',
    }
    dropPrivateAggregates(p)
    assert.equal('aggregates' in p, false)
    assert.equal(p['searchFields'], 'details.description')
  })
})
