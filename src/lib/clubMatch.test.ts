import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { pickMatchingClub, type ClubMatchCandidate } from './clubMatch.js'

const mizner: ClubMatchCandidate = {
  name: 'Mizner Country Club',
  repliersFilters: { neighborhood: ['Mizner Country Club'] },
  orderIndex: 0,
}

describe('pickMatchingClub', () => {
  it('matches an exact neighborhood filter', () => {
    const club = pickMatchingClub([mizner], { neighborhood: 'Mizner Country Club', city: 'Boca Raton' })
    assert.equal(club?.name, 'Mizner Country Club')
  })

  it('does not match a neighborhood that only shares a shortened club name', () => {
    assert.equal(
      pickMatchingClub([mizner], { neighborhood: 'Mizner Court Condo', city: 'Boca Raton' }),
      null,
    )
    assert.equal(
      pickMatchingClub(
        [{ name: 'Polo Club', repliersFilters: { neighborhood: ['Polo Club'] } }],
        { neighborhood: 'Royal Palm Polo', city: 'Boca Raton' },
      ),
      null,
    )
  })

  it('matches an admin subdivision raw spelling', () => {
    const club = pickMatchingClub(
      [{ ...mizner, subdivisionRaws: ['Triple H Ranch Plat'] }],
      { neighborhood: 'Triple H Ranch Plat' },
    )
    assert.equal(club?.name, 'Mizner Country Club')
  })

  it('matches a listing inside the boundary without a name hit', () => {
    const club = pickMatchingClub(
      [{
        name: 'Mirasol Country Club',
        boundary: [[[-1, -1], [-1, 1], [1, 1], [1, -1]]],
        repliersFilters: { neighborhood: [] },
      }],
      { neighborhood: 'Unrelated Plat', lat: 0, lng: 0 },
    )
    assert.equal(club?.name, 'Mirasol Country Club')
  })
})
