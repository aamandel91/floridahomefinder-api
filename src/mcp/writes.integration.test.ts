import './testEnv.js'
import { after, before, describe, it } from 'node:test'
import assert from 'node:assert/strict'
import mongoose from 'mongoose'
import http from 'node:http'
import crypto from 'node:crypto'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { createMcpServer } from './server.js'
import { resetRateLimits } from './rateLimit.js'
import type { ApiKeyScope } from '../models/ApiKey.js'

/**
 * End-to-end preview → apply → undo through a real MCP client and MongoDB.
 * Needs a throwaway database: MCP_TEST_MONGO_URI=mongodb://127.0.0.1:27018
 * (skipped without it). Never point this at a real database.
 */
const URI = process.env['MCP_TEST_MONGO_URI']
const skip = !URI && 'MCP_TEST_MONGO_URI not set'

type Result = { isError?: boolean; content: Array<{ type: string; text?: string }> }

async function connect(scopes: ApiKeyScope[], keyId: string) {
  const server = createMcpServer({ scopes, keyName: `test-${keyId}`, keyId })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  const client = new Client({ name: 'test', version: '1' })
  await client.connect(b)
  return async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as Result
    const text = r.content?.[0]?.text ?? ''
    let json: any
    try {
      json = JSON.parse(text)
    } catch {
      json = text
    }
    return { isError: r.isError === true, json, text, all: r.content }
  }
}

describe('MCP writes: preview, apply, undo', { skip }, () => {
  let call: Awaited<ReturnType<typeof connect>>
  let other: Awaited<ReturnType<typeof connect>>
  let readOnly: Awaited<ReturnType<typeof connect>>
  const db = () => mongoose.connection.db!

  before(async () => {
    await mongoose.connect(`${URI}/mcp_test_${Date.now()}`)
    call = await connect(['read', 'write', 'leads'], 'aaaaaaaaaaaaaaaaaaaaaaaa')
    other = await connect(['read', 'write', 'leads'], 'bbbbbbbbbbbbbbbbbbbbbbbb')
    readOnly = await connect(['read'], 'cccccccccccccccccccccccc')
  })

  after(async () => {
    await mongoose.connection.db?.dropDatabase()
    await mongoose.disconnect()
  })

  it('a write tool only saves a preview', async () => {
    const r = await call('admin_setting_update', { key: 'mcp_test', value: { a: 1 }, request: 'set the test key' })
    assert.equal(r.isError, false, r.text)
    assert.match(r.json.change_id, /^mcp_[0-9a-f]{16}$/)
    assert.equal(r.json.status, 'preview')
    assert.equal(await db().collection('adminsettings').countDocuments({ key: 'mcp_test' }), 0)
  })

  it('apply needs confirm: true, the same key, once', async () => {
    const p = await call('admin_setting_update', { key: 'mcp_test', value: { a: 1 } })
    const id = p.json.change_id
    assert.equal((await call('apply_change', { change_id: id, confirm: false })).isError, true)
    const wrongKey = await other('apply_change', { change_id: id, confirm: true })
    assert.equal(wrongKey.isError, true)
    assert.match(wrongKey.text, /different API key/)
    const ok = await call('apply_change', { change_id: id, confirm: true })
    assert.equal(ok.isError, false, ok.text)
    const doc = await db().collection('adminsettings').findOne({ key: 'mcp_test' })
    assert.deepEqual(doc?.['value'], { a: 1 })
    const again = await call('apply_change', { change_id: id, confirm: true })
    assert.equal(again.isError, true)
    assert.match(again.text, /already applied/)
  })

  it('undo puts the doc back (here: removes a setting that did not exist)', async () => {
    await db().collection('adminsettings').deleteOne({ key: 'mcp_undo' })
    const p = await call('admin_setting_update', { key: 'mcp_undo', value: 5 })
    await call('apply_change', { change_id: p.json.change_id, confirm: true })
    assert.equal(await db().collection('adminsettings').countDocuments({ key: 'mcp_undo' }), 1)
    const u = await call('undo_change', { change_id: p.json.change_id })
    assert.equal(u.isError, false, u.text)
    assert.equal(await db().collection('adminsettings').countDocuments({ key: 'mcp_undo' }), 1, 'undo preview changes nothing')
    const applied = await call('apply_change', { change_id: u.json.change_id, confirm: true })
    assert.equal(applied.isError, false, applied.text)
    assert.equal(await db().collection('adminsettings').countDocuments({ key: 'mcp_undo' }), 0)
    const twice = await call('undo_change', { change_id: p.json.change_id })
    assert.equal(twice.isError, true)
  })

  it('undo restores the previous value and refuses after a later edit', async () => {
    await db().collection('adminsettings').insertOne({ key: 'mcp_conflict', value: 'old' })
    const p = await call('admin_setting_update', { key: 'mcp_conflict', value: 'new' })
    await call('apply_change', { change_id: p.json.change_id, confirm: true })
    await db().collection('adminsettings').updateOne({ key: 'mcp_conflict' }, { $set: { value: 'edited later' } })
    const u = await call('undo_change', { change_id: p.json.change_id })
    assert.equal(u.isError, true)
    assert.match(u.text, /changed again/)

    const p2 = await call('admin_setting_update', { key: 'mcp_conflict', value: 'newer' })
    await call('apply_change', { change_id: p2.json.change_id, confirm: true })
    const u2 = await call('undo_change', { change_id: p2.json.change_id })
    await call('apply_change', { change_id: u2.json.change_id, confirm: true })
    const doc = await db().collection('adminsettings').findOne({ key: 'mcp_conflict' })
    assert.equal(doc?.['value'], 'edited later')
  })

  it('create then undo deletes what was created', async () => {
    const p = await call('create_area', { name: 'MCP Test Area', status: 'draft' })
    assert.equal(p.isError, false, p.text)
    assert.equal(await db().collection('areas').countDocuments({ slug: 'mcp-test-area' }), 0)
    const a = await call('apply_change', { change_id: p.json.change_id, confirm: true })
    assert.equal(a.isError, false, a.text)
    assert.equal(await db().collection('areas').countDocuments({ slug: 'mcp-test-area' }), 1)
    const u = await call('undo_change', { change_id: p.json.change_id })
    await call('apply_change', { change_id: u.json.change_id, confirm: true })
    assert.equal(await db().collection('areas').countDocuments({ slug: 'mcp-test-area' }), 0)
  })

  it('delete then undo puts the doc back', async () => {
    const p = await call('create_area', { name: 'Keep Me', status: 'draft' })
    await call('apply_change', { change_id: p.json.change_id, confirm: true })
    const before = await db().collection('areas').findOne({ slug: 'keep-me' })
    const d = await call('delete_area', { id_or_slug: 'keep-me' })
    assert.equal(d.json.current?.[0]?.doc?.slug, 'keep-me', 'preview shows the doc as it is now')
    await call('apply_change', { change_id: d.json.change_id, confirm: true })
    assert.equal(await db().collection('areas').countDocuments({ slug: 'keep-me' }), 0)
    const u = await call('undo_change', { change_id: d.json.change_id })
    await call('apply_change', { change_id: u.json.change_id, confirm: true })
    const back = await db().collection('areas').findOne({ slug: 'keep-me' })
    assert.deepEqual(back, before)
  })

  it('an expired preview cannot be applied', async () => {
    const p = await call('admin_setting_update', { key: 'mcp_expired', value: 1 })
    await db().collection('mcp_changes').updateOne({ id: p.json.change_id }, { $set: { expiresAt: new Date(Date.now() - 1000) } })
    const r = await call('apply_change', { change_id: p.json.change_id, confirm: true })
    assert.equal(r.isError, true)
    assert.match(r.text, /expired/)
  })

  it('a cancelled preview cannot be applied', async () => {
    const p = await call('admin_setting_update', { key: 'mcp_cancel', value: 1 })
    assert.equal((await call('cancel_change', { change_id: p.json.change_id })).isError, false)
    assert.equal((await call('apply_change', { change_id: p.json.change_id, confirm: true })).isError, true)
  })

  it('only the key that made a preview can cancel it', async () => {
    const p = await call('admin_setting_update', { key: 'mcp_cancel_owner', value: 1 })
    const byOther = await other('cancel_change', { change_id: p.json.change_id })
    assert.equal(byOther.isError, true)
    assert.equal((await readOnly('cancel_change', { change_id: p.json.change_id })).isError, true)
    const row = await db().collection('mcp_changes').findOne({ id: p.json.change_id })
    assert.equal(row?.['status'], 'preview')
  })

  it('lead changes are hidden from keys without the leads scope', async () => {
    const p = await call('stop_home_value_alert', { email: 'lead@example.com', id: new mongoose.Types.ObjectId().toHexString() })
    assert.equal(p.isError, false, p.text)
    const noLeads = await connect(['read', 'write'], 'eeeeeeeeeeeeeeeeeeeeeeee')
    const list = await noLeads('list_changes', { limit: 200 })
    assert.doesNotMatch(list.text, /lead@example\.com/)
    assert.equal((await noLeads('list_changes', { tool: 'stop_home_value_alert' })).json.count, 0)
    assert.equal((await noLeads('get_change', { change_id: p.json.change_id })).isError, true)
    assert.match((await call('get_change', { change_id: p.json.change_id })).text, /lead@example\.com/)
  })

  it('tools that change something are not marked read-only', async () => {
    const server = createMcpServer({ scopes: ['read'], keyName: 't', keyId: 'ffffffffffffffffffffffff' })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const client = new Client({ name: 'test', version: '1' })
    await client.connect(b)
    const { tools } = await client.listTools()
    const hint = (n: string) => tools.find((t) => t.name === n)?.annotations?.readOnlyHint
    for (const n of ['apply_change', 'cancel_change', 'undo_change', 'page_health', 'crm_change_apply', 'admin_setting_update']) {
      assert.equal(hint(n), false, n)
    }
    assert.equal(hint('get_mls_listing'), true)
  })

  it('a read-only key cannot preview or apply', async () => {
    const r = await readOnly('admin_setting_update', { key: 'x', value: 1 })
    assert.equal(r.isError, true)
    assert.match(r.text, /read-only/)
  })

  it('lead tools need the leads scope', async () => {
    const r = await readOnly('find_leads', { query: 'a' })
    assert.equal(r.isError, true)
    assert.match(r.text, /leads/)
    assert.equal((await call('find_leads', { query: 'nobody' })).isError, false)
  })

  it('a key cannot make a key with more scopes, and the failure is logged', async () => {
    const limited = await connect(['read', 'write'], 'dddddddddddddddddddddddd')
    const p = await limited('create_api_key', { name: 'too much', scopes: ['read', 'leads'] })
    const r = await limited('apply_change', { change_id: p.json.change_id, confirm: true })
    assert.equal(r.isError, true)
    const row = await db().collection('mcp_changes').findOne({ id: p.json.change_id })
    assert.equal(row?.['status'], 'failed')
  })

  it('created API key secrets never reach the change log', async () => {
    const p = await call('create_api_key', { name: 'log check', scopes: ['read'] })
    const r = await call('apply_change', { change_id: p.json.change_id, confirm: true })
    assert.equal(r.isError, false, r.text)
    assert.match(r.text, /fc_live_/)
    const row = await db().collection('mcp_changes').findOne({ id: p.json.change_id })
    assert.doesNotMatch(JSON.stringify(row), /fc_live_[0-9a-f]{20}/)
    const g = await call('get_change', { change_id: p.json.change_id })
    assert.doesNotMatch(g.text, /fc_live_[0-9a-f]{20}|keyHash"\s*:\s*"[0-9a-f]{20}/)
  })

  it('a key cannot revoke itself', async () => {
    const own = await mongoose.connection.db!.collection('apikeys').insertOne({
      _id: new mongoose.Types.ObjectId('aaaaaaaaaaaaaaaaaaaaaaaa'),
      name: 'test-aaaaaaaaaaaaaaaaaaaaaaaa',
      keyHash: 'x'.repeat(64),
      prefix: 'fc_live_self',
      scopes: ['read', 'write', 'leads'],
      revokedAt: null,
    })
    const p = await call('revoke_api_key', { id_or_prefix: String(own.insertedId) })
    const r = await call('apply_change', { change_id: p.json.change_id, confirm: true })
    assert.equal(r.isError, true)
    assert.match(r.text, /Refusing/)
  })

  it('neighborhood master groups and bulk changes preview, apply and undo', async () => {
    const pages = db().collection('neighborhood_pages')
    const page = (name: string, city: string) => ({
      _id: new mongoose.Types.ObjectId(),
      citySlug: city.toLowerCase().replace(/ /g, '-'),
      cityName: city,
      name,
      slug: name.toLowerCase().replace(/ /g, '-'),
      mlsNames: [name.toUpperCase()],
      status: 'suggested',
      kind: 'neighborhood',
      parentId: null,
    })
    const master = page('Heron Bay', 'Parkland')
    const east = page('Heron Bay East', 'Parkland')
    const two = page('Heron Bay Two', 'Coral Springs')
    const other = page('Pine Ridge', 'Parkland')
    await pages.insertMany([master, east, two, other])
    const ids = [east, two].map((p) => String(p._id))

    // A stand-in website that records which live pages it was asked to rebuild.
    const rebuilt: string[][] = []
    const web = http.createServer((req, res) => {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => {
        const paths = JSON.parse(body).paths as string[]
        rebuilt.push(paths)
        res.end(JSON.stringify({ revalidated: paths.length }))
      })
    })
    await new Promise<void>((r) => web.listen(0, r))
    const keys = { JWT_PRIVATE_KEY: process.env['JWT_PRIVATE_KEY'], WEB_URL: process.env['WEB_URL'] }
    process.env['JWT_PRIVATE_KEY'] = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
    process.env['WEB_URL'] = `http://127.0.0.1:${(web.address() as { port: number }).port}`

    const noName = await call('set_neighborhood_master', { ids, masterId: String(master._id) })
    assert.equal(noName.isError, true)
    assert.match(noName.text, /final name/)
    const p = await call('set_neighborhood_master', { ids, masterId: String(master._id), masterName: 'Heron Bay' })
    assert.equal(p.isError, false, p.text)
    assert.equal(await pages.countDocuments({ parentId: master._id }), 0, 'preview changes nothing')
    const a = await call('apply_change', { change_id: p.json.change_id, confirm: true })
    assert.equal(a.isError, false, a.text)
    assert.equal(await pages.countDocuments({ parentId: master._id, parentSource: 'admin' }), 2)
    assert.match(a.text, /3 live pages refreshed/)
    assert.deepEqual(rebuilt.pop()?.sort(), ['/coral-springs/heron-bay-two', '/parkland/heron-bay', '/parkland/heron-bay-east'])
    const listed = await call('neighborhood_pages', { group: 'pages' })
    assert.deepEqual(listed.json.pages.map((x: { name: string }) => x.name).sort(), ['Heron Bay', 'Pine Ridge'])
    assert.equal(listed.json.pages.find((x: { name: string }) => x.name === 'Heron Bay').subCount, 2)
    const u = await call('undo_change', { change_id: p.json.change_id })
    assert.equal(u.isError, false, u.text)
    assert.equal((await call('apply_change', { change_id: u.json.change_id, confirm: true })).isError, false)
    assert.equal(await pages.countDocuments({ parentId: master._id }), 0)
    assert.equal(rebuilt.pop()?.length, 3, 'undo rebuilds the live pages too')

    // "Add every match now": the preview shows the pages it would move.
    const m = await call('attach_matching_to_master', { masterId: String(master._id) })
    assert.equal(m.isError, false, m.text)
    const shown = m.json.current.map((c: { doc: { name: string } }) => c.doc.name).sort()
    assert.deepEqual(shown, ['Heron Bay', 'Heron Bay East'], 'same city only, Pine Ridge left out')
    await call('apply_change', { change_id: m.json.change_id, confirm: true })
    assert.equal((await pages.findOne({ _id: east._id }))?.['parentId']?.toString(), String(master._id))
    assert.equal((await pages.findOne({ _id: two._id }))?.['parentId'], null)

    const b = await call('bulk_update_neighborhood_pages', { ids: [String(other._id)], action: 'approve' })
    await call('apply_change', { change_id: b.json.change_id, confirm: true })
    assert.equal((await pages.findOne({ _id: other._id }))?.['status'], 'approved')
    const bu = await call('undo_change', { change_id: b.json.change_id })
    await call('apply_change', { change_id: bu.json.change_id, confirm: true })
    assert.equal((await pages.findOne({ _id: other._id }))?.['status'], 'suggested')
    assert.deepEqual(rebuilt.pop(), ['/parkland/pine-ridge'])

    // Merge: the final name and URL are picked in the same step (Andy 2026-12-18).
    const isles = page('Heron Isles', 'Parkland')
    const isles2 = page('Heron Isles Sec 2', 'Parkland')
    await pages.insertMany([isles, isles2])
    const merge = { targetId: String(isles._id), sourceIds: [String(isles2._id)] }
    assert.equal((await call('merge_neighborhood_pages', merge)).isError, true, 'no final name, no merge')
    const mp = await call('merge_neighborhood_pages', { ...merge, name: 'The Isles at Heron Bay', slug: 'heron-isles-sec-2', seoTitle: 'Isles homes' })
    assert.equal(mp.isError, false, mp.text)
    const ma = await call('apply_change', { change_id: mp.json.change_id, confirm: true })
    assert.equal(ma.isError, false, ma.text)
    const kept = await pages.findOne({ _id: isles._id })
    assert.equal(kept?.['name'], 'The Isles at Heron Bay')
    assert.equal(kept?.['slug'], 'heron-isles-sec-2', "a merged page's URL can be the final one")
    assert.equal(kept?.['seoTitle'], 'Isles homes')
    assert.deepEqual(kept?.['mlsNames'], ['HERON ISLES', 'HERON ISLES SEC 2'])
    assert.deepEqual(kept?.['formerSlugs'], [{ citySlug: 'parkland', slug: 'heron-isles' }], 'old URL redirects, the new one is not a redirect')
    assert.equal(await pages.countDocuments({ _id: isles2._id }), 0)
    const taken = await call('merge_neighborhood_pages', { targetId: String(other._id), sourceIds: [String(isles._id)], name: 'X Y', slug: 'heron-bay' })
    const takenApply = await call('apply_change', { change_id: taken.json.change_id, confirm: true })
    assert.match(takenApply.text, /already uses that URL/)
    assert.equal(await pages.countDocuments({ _id: isles._id }), 1, 'a taken URL stops the merge before anything changes')

    web.close()
    for (const [k, v] of Object.entries(keys)) {
      if (v == null) delete process.env[k]
      else process.env[k] = v
    }
  })

  it('list_changes shows the log, newest first', async () => {
    const r = await call('list_changes', { limit: 5 })
    assert.equal(r.isError, false)
    assert.ok(r.json.changes.length > 0)
    const times = r.json.changes.map((c: { createdAt: string }) => Date.parse(c.createdAt))
    assert.deepEqual([...times].sort((a, b) => b - a), times)
  })

  it('heavy tools are rate limited per key', async () => {
    resetRateLimits()
    let limited = false
    for (let i = 0; i < 12 && !limited; i++) {
      const r = await call('leads_follow_up', {})
      if (/Rate limit/.test(r.text)) limited = true
    }
    // SureSend is not configured in tests, so leads_follow_up stops before the
    // slot is taken; use area_prospects instead.
    if (!limited) {
      for (let i = 0; i < 12 && !limited; i++) {
        const r = await call('area_prospects', { zips: ['33432'] })
        if (/Rate limit/.test(r.text)) limited = true
      }
    }
    assert.ok(limited)
    resetRateLimits()
  })
})
