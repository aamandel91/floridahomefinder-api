import { test } from 'node:test'
import assert from 'node:assert/strict'

import { fairHousingFlag, parseCityPageSettings } from './cityPageSettings.js'

test('only keys in the body change, and blank text clears the field', () => {
  const r = parseCityPageSettings({ hidden: true, intro: '  ', metaTitle: ' Boca homes ' })
  assert.ok(r.ok)
  assert.deepEqual(r.update.$set, { hidden: true, metaTitle: 'Boca homes' })
  assert.deepEqual(r.update.$unset, { intro: 1 })
})

test('photo must be an https address', () => {
  const r = parseCityPageSettings({ heroImageUrl: 'http://example.com/a.jpg' })
  assert.equal(r.ok, false)
  assert.ok(parseCityPageSettings({ heroImageUrl: 'https://res.cloudinary.com/x/a.jpg' }).ok)
})

test('order is a whole number from 0 to 999', () => {
  assert.equal(parseCityPageSettings({ orderIndex: -1 }).ok, false)
  assert.equal(parseCityPageSettings({ orderIndex: 1.5 }).ok, false)
  const r = parseCityPageSettings({ orderIndex: '3' })
  assert.ok(r.ok)
  assert.equal(r.update.$set.orderIndex, 3)
})

test('guide drops empty rows and needs a heading on filled ones', () => {
  const r = parseCityPageSettings({
    lifestyle: {
      guide: [
        { heading: 'On the water', blurb: 'Canal homes.', neighborhoods: ['Boca Harbour', ' '] },
        { heading: '', blurb: '', neighborhoods: [] },
      ],
      thingsToDo: [{ name: 'Mizner Park', blurb: 'Shops.' }, { name: '', blurb: '' }],
    },
  })
  assert.ok(r.ok)
  assert.deepEqual(r.update.$set.lifestyle, {
    guide: [{ heading: 'On the water', blurb: 'Canal homes.', neighborhoods: ['Boca Harbour'] }],
    thingsToDo: [{ name: 'Mizner Park', blurb: 'Shops.' }],
  })
  assert.equal(
    parseCityPageSettings({ lifestyle: { guide: [{ heading: '', blurb: 'Text' }], thingsToDo: [] } }).ok,
    false,
  )
})

test('lifestyle null means use the built-in copy', () => {
  const r = parseCityPageSettings({ lifestyle: null })
  assert.ok(r.ok)
  assert.equal(r.update.$set.lifestyle, null)
})

test('fair-housing words are refused in intro and guide copy', () => {
  const intro = parseCityPageSettings({ intro: 'Great for young families.' })
  assert.equal(intro.ok, false)
  assert.match((intro as { message: string }).message, /fair housing/)
  const guide = parseCityPageSettings({
    lifestyle: { guide: [{ heading: 'Safe streets', blurb: '' }], thingsToDo: [] },
  })
  assert.equal(guide.ok, false)
  assert.equal(parseCityPageSettings({ metaTitle: 'Homes for young couples' }).ok, false)
  assert.equal(fairHousingFlag('Single-family homes near Young Circle'), null)
})
