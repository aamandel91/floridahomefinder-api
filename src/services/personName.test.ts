import { test } from 'node:test'
import assert from 'node:assert/strict'

import { cleanPersonName, splitNickname } from './personName.js'
import { resolveProvidedName } from './suresendName.js'

test('drops a bracket that repeats the name', () => {
  assert.equal(cleanPersonName('Andy Mandel (Andy Mandel)'), 'Andy Mandel')
  assert.equal(cleanPersonName(' andy  mandel (Andy Mandel) '), 'andy mandel')
  assert.equal(cleanPersonName('Andy Mandel ()'), 'Andy Mandel')
})

test('keeps real nicknames and plain names in the account name', () => {
  assert.equal(cleanPersonName('Robert Smith (Bob)'), 'Robert Smith (Bob)')
  assert.equal(cleanPersonName('Jane Doe'), 'Jane Doe')
  assert.equal(cleanPersonName(''), '')
})

test('splits a nickname off', () => {
  assert.deepEqual(splitNickname('Robert Smith (Bob)'), { name: 'Robert Smith', nickname: 'Bob' })
  assert.deepEqual(splitNickname('Andy Mandel (Andy Mandel)'), { name: 'Andy Mandel' })
  assert.deepEqual(splitNickname('Jane Doe'), { name: 'Jane Doe' })
  assert.deepEqual(splitNickname('Robert (Bob) Smith'), { name: 'Robert Smith', nickname: 'Bob' })
})

test('SureSend name split: repeat dropped, nickname kept out of the last name', () => {
  assert.deepEqual(resolveProvidedName({ name: 'Andy Mandel (Andy Mandel)' }, 'a@x.com'), {
    firstName: 'Andy',
    lastName: 'Mandel',
  })
  assert.deepEqual(resolveProvidedName({ name: 'Robert Smith (Bob)' }, 'r@x.com'), {
    firstName: 'Robert',
    lastName: 'Smith',
    nickname: 'Bob',
  })
})
