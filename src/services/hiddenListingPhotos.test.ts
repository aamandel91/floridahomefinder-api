/**
 * Run: node --import tsx/esm --test src/services/hiddenListingPhotos.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import {
  hidePhotos,
  normalizeMls,
  setHiddenPhotosForTest,
  stripHiddenPhotos,
} from './hiddenListingPhotos.js'

describe('hidden listing photos', () => {
  setHiddenPhotosForTest(['F10012345'])

  it('normalizes MLS numbers', () => {
    assert.equal(normalizeMls(' f10012345 '), 'F10012345')
    assert.equal(normalizeMls('<script>'), '')
  })

  it('strips photos from a closed listing on the list', () => {
    const l = stripHiddenPhotos({ mlsNumber: 'f10012345', status: 'U', images: ['a.jpg'], imagesScore: [1], photoCount: 1 })
    assert.deepEqual(l.images, [])
    assert.equal(l.imagesScore, undefined)
    assert.equal(l.photoCount, 0)
    assert.equal(l.photosHidden, true)
  })

  it('keeps photos while active, or when not on the list', () => {
    assert.deepEqual(stripHiddenPhotos({ mlsNumber: 'F10012345', status: 'A', images: ['a.jpg'] }).images, ['a.jpg'])
    assert.deepEqual(stripHiddenPhotos({ mlsNumber: 'F999', status: 'U', images: ['a.jpg'] }).images, ['a.jpg'])
  })

  it('covers comparables and history rows', () => {
    const l = hidePhotos({
      mlsNumber: 'X1',
      status: 'A',
      images: ['a.jpg'],
      comparables: [{ mlsNumber: 'F10012345', status: 'U', images: ['c.jpg'] }],
      history: [{ mlsNumber: 'F10012345', status: 'U', images: ['h.jpg'] }],
    })
    assert.deepEqual(l.images, ['a.jpg'])
    assert.deepEqual(l.comparables[0].images, [])
    assert.deepEqual(l.history[0].images, [])
  })
})
