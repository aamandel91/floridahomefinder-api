import { describe, it } from 'node:test'
import assert from 'node:assert/strict'
import { TeamMemberModel } from '../models/TeamMember.js'
import { syncTeamFromSureSend, toE164 } from './teamSureSendSync.js'

type Doc = Record<string, any>

/** Swap the model's query methods for an in-memory list. */
function withFakeModel(docs: Doc[], fn: () => Promise<void>) {
  const m = TeamMemberModel as any
  const saved = { findOne: m.findOne, create: m.create, exists: m.exists, updateOne: m.updateOne, find: m.find }
  const match = (d: Doc, q: Doc) =>
    Object.entries(q).every(([k, v]) =>
      v && typeof v === 'object' && '$nin' in v ? !(v.$nin as unknown[]).includes(d[k] ?? null) : d[k] === v)
  m.findOne = async (q: Doc) => docs.find((d) => match(d, q)) ?? null
  m.exists = async (q: Doc) => docs.some((d) => match(d, q))
  m.find = async (q: Doc) => docs.filter((d) => match(d, q))
  m.create = async (d: Doc) => { docs.push({ _id: `new${docs.length}`, ...d }); return d }
  m.updateOne = async (q: Doc, u: Doc) => { Object.assign(docs.find((d) => d._id === q._id)!, u.$set) }
  return fn().finally(() => Object.assign(m, saved))
}

const users = async () => [
  { id: 'u1', firstName: 'Andy', lastName: 'Mandel', email: 'Andy@Example.com', phone: '(954) 555-0101' },
  { id: 'u2', firstName: 'Lauren', lastName: 'Stone', email: 'lauren@example.com' },
  { id: 'u3', firstName: 'No', lastName: 'Email' },
]

describe('syncTeamFromSureSend', () => {
  it('creates, links by email, and switches off users who left SureSend', async () => {
    const docs: Doc[] = [
      { _id: 'a', fullName: 'Andy M', email: 'andy@example.com', suresendUserId: null, active: true, phoneE164: null },
      { _id: 'b', fullName: 'Gone Agent', email: 'gone@example.com', suresendUserId: 'u9', active: true },
      { _id: 'c', fullName: 'Hand Added', email: 'hand@example.com', suresendUserId: null, active: true },
      { _id: 'd', fullName: 'Lauren Other', slug: 'lauren-stone', email: 'x@example.com', suresendUserId: null, active: true },
    ]
    await withFakeModel(docs, async () => {
      const r = await syncTeamFromSureSend({}, users as any)
      assert.equal(r.users, 2)
      assert.deepEqual(r.changes.map((c) => c.action).sort(), ['create', 'deactivate', 'update'])
      const andy = docs.find((d) => d._id === 'a')!
      assert.equal(andy.suresendUserId, 'u1')
      assert.equal(andy.fullName, 'Andy Mandel')
      assert.equal(andy.phoneE164, '+19545550101')
      const lauren = docs.find((d) => d.suresendUserId === 'u2')!
      assert.equal(lauren.slug, 'lauren-stone-2')
      assert.equal(lauren.tenantScope, 'floridahomefinder')
      assert.equal(docs.find((d) => d._id === 'b')!.active, false)
      assert.equal(docs.find((d) => d._id === 'c')!.active, true)
    })
  })

  it('dry run changes nothing', async () => {
    const docs: Doc[] = []
    await withFakeModel(docs, async () => {
      const r = await syncTeamFromSureSend({ dryRun: true }, users as any)
      assert.equal(r.changes.length, 2)
      assert.equal(docs.length, 0)
    })
  })

  it('keeps a phone set on the admin Team page', async () => {
    const docs: Doc[] = [
      { _id: 'a', fullName: 'Andy Mandel', email: 'andy@example.com', suresendUserId: 'u1', active: true, phoneE164: '+19542805673' },
    ]
    await withFakeModel(docs, async () => {
      await syncTeamFromSureSend({}, users as any)
      assert.equal(docs[0]!.phoneE164, '+19542805673')
    })
  })

  it('does not switch anyone off when SureSend returns no users', async () => {
    const docs: Doc[] = [{ _id: 'b', fullName: 'X', suresendUserId: 'u9', active: true }]
    await withFakeModel(docs, async () => {
      await syncTeamFromSureSend({}, async () => [])
      assert.equal(docs[0]!.active, true)
    })
  })

  it('formats US phones', () => {
    assert.equal(toE164('954.280.5673'), '+19542805673')
    assert.equal(toE164('1-954-280-5673'), '+19542805673')
    assert.equal(toE164('123'), null)
  })
})
