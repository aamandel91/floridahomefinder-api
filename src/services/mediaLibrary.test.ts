/**
 * Run: node --import tsx/esm --test src/services/mediaLibrary.test.ts
 */
import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { mediaFolder, mediaUploadError, safeFileName } from './mediaLibrary.js'

describe('media library rules', () => {
  it('allows photos, PDFs and MP4 up to 15 MB', () => {
    assert.equal(mediaUploadError({ mimetype: 'image/jpeg', size: 1000, originalname: 'a.jpg' }), null)
    assert.equal(mediaUploadError({ mimetype: 'application/pdf', size: 1000, originalname: 'a.pdf' }), null)
    assert.match(mediaUploadError({ mimetype: 'image/jpeg', size: 16 * 1024 * 1024, originalname: 'a.jpg' })!, /15 MB/)
  })
  it('refuses SVG and other types', () => {
    assert.match(mediaUploadError({ mimetype: 'image/svg+xml', size: 10, originalname: 'a.svg' })!, /SVG/)
    assert.match(mediaUploadError({ mimetype: 'text/html', size: 10, originalname: 'a.html' })!, /JPG/)
  })
  it('keeps folders and names tidy', () => {
    assert.equal(mediaFolder('Team'), 'team')
    assert.equal(mediaFolder('../etc'), 'library')
    assert.equal(safeFileName('My House (1).JPG'), 'My-House-1')
  })
})
