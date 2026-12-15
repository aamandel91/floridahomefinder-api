import { test } from 'node:test'
import assert from 'node:assert/strict'

import { cleanPersonName } from './personName.js'
import { resolveProvidedName } from './suresendName.js'

test('drops a bracket that repeats the name', () => {
  assert.equal(cleanPersonName('Andy Mandel (Andy Mandel)'), 'Andy Mandel')
  assert.equal(cleanPersonName(' andy  mandel (Andy Mandel) '), 'andy mandel')
  assert.equal(cleanPersonName('Andy Mandel ()'), 'Andy Mandel')
})

test('keeps real nicknames and plain names', () => {
  assert.equal(cleanPersonName('Robert Smith (Bob)'), 'Robert Smith (Bob)')
  assert.equal(cleanPersonName('Jane Doe'), 'Jane Doe')
  assert.equal(cleanPersonName(''), '')
})

test('SureSend name split uses the cleaned name', () => {
  assert.deepEqual(resolveProvidedName({ name: 'Andy Mandel (Andy Mandel)' }, 'a@x.com'), {
    firstName: 'Andy',
    lastName: 'Mandel',
  })
})
