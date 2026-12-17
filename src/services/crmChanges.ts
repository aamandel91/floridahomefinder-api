import crypto from 'node:crypto'
import mongoose from 'mongoose'

import { latestLeadsById } from './whoToCall.js'
import {
  doNotContactPondIds,
  findPersonRoutingByEmail,
  applyTagsToPerson,
  createNoteForPerson,
  createTaskForPerson,
  nextBusinessDay,
  removeTagsFromPerson,
} from './suresend.js'

/**
 * SureSend changes from the who-to-call list, ALWAYS in two steps
 * (Ruuster parity: crm_change_preview / crm_change_apply):
 *
 *   1. preview: writes nothing, saves what would change and returns it.
 *   2. apply:   only with confirm=true, only for an unexpired preview, once.
 *
 * Every change is kept 180 days with who asked, the request in their words and
 * the result for each person. A tag change can be undone (as a new preview).
 * Only people on the latest who-to-call list can be changed.
 */

export const CRM_CHANGE_ACTIONS = ['add_tag', 'remove_tag', 'call_task', 'note'] as const
export type CrmChangeAction = (typeof CRM_CHANGE_ACTIONS)[number]

export type CrmChangeInput = {
  action: CrmChangeAction
  personIds: string[]
  /** add_tag / remove_tag: an existing SureSend tag name. */
  tag?: string
  /** call_task: task name; note: subject. */
  title?: string
  /** note: body. */
  body?: string
  /** The person's own words, kept on record. */
  request?: string
  undoOf?: string
}

export type CrmChange = CrmChangeInput & {
  id: string
  status: 'preview' | 'applying' | 'applied' | 'cancelled'
  createdBy: string
  createdAt: Date
  expiresAt: Date
  people: Array<{ personId: string; name: string; email: string }>
  summary: string
  appliedAt?: Date
  results?: Array<{ personId: string; ok: boolean; error?: string }>
}

const COLLECTION = 'crm_changes'
const PREVIEW_TTL_MS = 60 * 60 * 1000
const MAX_PEOPLE = 200

function col(): mongoose.mongo.Collection<CrmChange> {
  const db = mongoose.connection.db
  if (!db) throw new Error('Database not connected')
  return db.collection<CrmChange>(COLLECTION)
}

let indexReady = false
async function ensureIndexes(): Promise<void> {
  if (indexReady) return
  await col().createIndex({ id: 1 }, { unique: true })
  await col().createIndex({ createdAt: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 })
  indexReady = true
}

export class CrmChangeError extends Error {
  status = 400
}

/** Pure: checks the input and returns the one-line summary shown before applying. */
export function describeChange(input: CrmChangeInput, count: number): string {
  const people = `${count} ${count === 1 ? 'person' : 'people'}`
  switch (input.action) {
    case 'add_tag':
      return `Add the tag "${input.tag}" to ${people}`
    case 'remove_tag':
      return `Remove the tag "${input.tag}" from ${people}`
    case 'call_task':
      return `Create a call task "${input.title}" (due next business day, 9 AM) for ${people}`
    case 'note':
      return `Add the note "${input.title}" to ${people}`
  }
}

export function validateChange(input: Partial<CrmChangeInput>): CrmChangeInput {
  const action = input.action
  if (!action || !CRM_CHANGE_ACTIONS.includes(action)) {
    throw new CrmChangeError(`action must be one of ${CRM_CHANGE_ACTIONS.join(', ')}`)
  }
  const personIds = Array.from(new Set((input.personIds || []).map(String).filter(Boolean)))
  if (!personIds.length) throw new CrmChangeError('Pick at least one person')
  if (personIds.length > MAX_PEOPLE) throw new CrmChangeError(`At most ${MAX_PEOPLE} people per change`)
  const tag = input.tag?.trim()
  const title = input.title?.trim()
  const body = input.body?.trim()
  if ((action === 'add_tag' || action === 'remove_tag') && !tag) throw new CrmChangeError('tag is required')
  if (action === 'call_task' && !title) throw new CrmChangeError('title is required')
  if (action === 'note' && (!title || !body)) throw new CrmChangeError('title and body are required')
  return {
    action,
    personIds,
    ...(tag ? { tag } : {}),
    ...(title ? { title } : {}),
    ...(body ? { body } : {}),
    ...(input.request?.trim() ? { request: input.request.trim().slice(0, 500) } : {}),
    ...(input.undoOf ? { undoOf: input.undoOf } : {}),
  }
}

type PersonRef = { name?: string; email: string }

/**
 * Step 1: save a preview. Writes nothing to SureSend.
 * People come from the latest who-to-call list, unless `known` already
 * resolved them (by email, or an undo of people changed before).
 */
export async function previewCrmChange(
  raw: Partial<CrmChangeInput>,
  createdBy: string,
  known?: Map<string, PersonRef>,
): Promise<CrmChange> {
  const input = validateChange(raw)
  const onList: Map<string, PersonRef> = known ?? (await latestLeadsById())
  const missing = input.personIds.filter((id) => !onList.has(id))
  if (missing.length) {
    throw new CrmChangeError(
      known
        ? `${missing.length} of these people could not be matched.`
        : `${missing.length} of these people are not on the latest who-to-call list. Refresh the list and pick again.`,
    )
  }
  await ensureIndexes()
  const now = new Date()
  const change: CrmChange = {
    ...input,
    id: `chg_${crypto.randomBytes(8).toString('hex')}`,
    status: 'preview',
    createdBy,
    createdAt: now,
    expiresAt: new Date(now.getTime() + PREVIEW_TTL_MS),
    people: input.personIds.map((personId) => {
      const lead = onList.get(personId)!
      return { personId, name: lead.name || lead.email, email: lead.email }
    }),
    summary: describeChange(input, input.personIds.length),
  }
  await col().insertOne({ ...change })
  return change
}

async function applyOne(change: CrmChange, personId: string): Promise<void> {
  switch (change.action) {
    case 'add_tag':
      return applyTagsToPerson(personId, [change.tag!])
    case 'remove_tag':
      return removeTagsFromPerson(personId, [change.tag!])
    case 'call_task':
      return createTaskForPerson(personId, change.title!, 'call', nextBusinessDay())
    case 'note':
      return createNoteForPerson(personId, change.title!, change.body!)
  }
}

/** Step 2: apply a preview the person saw. Needs confirm=true; runs once. */
export async function applyCrmChange(id: string, confirm: unknown): Promise<CrmChange> {
  if (confirm !== true) throw new CrmChangeError('Applying a change needs confirm: true after the preview was shown')
  const claimed = await col().findOneAndUpdate(
    { id, status: 'preview', expiresAt: { $gt: new Date() } },
    { $set: { status: 'applying' } },
    { returnDocument: 'after' },
  )
  if (!claimed) {
    const existing = await col().findOne({ id })
    if (!existing) throw new CrmChangeError('No such change')
    if (existing.status !== 'preview') throw new CrmChangeError(`This change is already ${existing.status}`)
    throw new CrmChangeError('This preview expired. Preview it again.')
  }
  const results: NonNullable<CrmChange['results']> = []
  for (const personId of claimed.personIds) {
    try {
      await applyOne(claimed, personId)
      results.push({ personId, ok: true })
    } catch (err) {
      results.push({ personId, ok: false, error: err instanceof Error ? err.message.slice(0, 200) : 'failed' })
    }
  }
  const appliedAt = new Date()
  await col().updateOne({ id }, { $set: { status: 'applied', appliedAt, results } })
  const { _id, ...rest } = claimed as CrmChange & { _id?: unknown }
  return { ...rest, status: 'applied', appliedAt, results }
}

export async function cancelCrmChange(id: string): Promise<void> {
  const r = await col().updateOne({ id, status: 'preview' }, { $set: { status: 'cancelled' } })
  if (!r.matchedCount) throw new CrmChangeError('Only a preview can be cancelled')
}

/**
 * Step 1 by email (MCP): each email is matched to its SureSend person.
 * Emails not in SureSend, or in a Do Not Contact pond, are left out and
 * listed, never changed.
 */
export async function previewCrmChangeByEmail(
  raw: Omit<Partial<CrmChangeInput>, 'personIds'> & { emails: string[] },
  createdBy: string,
): Promise<{ change: CrmChange; skipped: Array<{ email: string; reason: string }> }> {
  const emails = Array.from(new Set((raw.emails || []).map((e) => String(e).trim().toLowerCase()).filter(Boolean)))
  if (!emails.length) throw new CrmChangeError('Pick at least one email')
  if (emails.length > MAX_PEOPLE) throw new CrmChangeError(`At most ${MAX_PEOPLE} people per change`)
  const dnc = await doNotContactPondIds()
  const known = new Map<string, PersonRef>()
  const skipped: Array<{ email: string; reason: string }> = []
  for (const email of emails) {
    const person = await findPersonRoutingByEmail(email)
    if (!person) skipped.push({ email, reason: 'not in SureSend' })
    else if (person.pondId && dnc.has(person.pondId)) skipped.push({ email, reason: 'in a Do Not Contact pond' })
    else if (!known.has(person.id)) known.set(person.id, { email })
  }
  if (!known.size) throw new CrmChangeError('None of these emails can be changed: ' + skipped.map((s) => `${s.email} (${s.reason})`).join(', '))
  const { emails: _e, ...rest } = raw
  const change = await previewCrmChange({ ...rest, personIds: [...known.keys()] }, createdBy, known)
  return { change, skipped }
}

export async function getCrmChange(id: string): Promise<CrmChange | null> {
  const row = await col().findOne({ id })
  if (!row) return null
  const { _id, ...rest } = row as CrmChange & { _id?: unknown }
  return rest as CrmChange
}

/** Undo an applied tag change: returns a NEW preview of the opposite change. */
export async function previewUndo(id: string, createdBy: string): Promise<CrmChange> {
  const original = await col().findOne({ id })
  if (!original || original.status !== 'applied') throw new CrmChangeError('Only an applied change can be undone')
  if (original.action !== 'add_tag' && original.action !== 'remove_tag') {
    throw new CrmChangeError('Tasks and notes cannot be undone from here; remove them in SureSend')
  }
  const undoing = await col().findOne({
    undoOf: id,
    $or: [{ status: { $in: ['applying', 'applied'] } }, { status: 'preview', expiresAt: { $gt: new Date() } }],
  })
  if (undoing) throw new CrmChangeError(`This change is already being undone (${undoing.id}, ${undoing.status})`)
  const okIds = (original.results || []).filter((r) => r.ok).map((r) => r.personId)
  // The people already changed: they may have left the who-to-call list since.
  const known = new Map(original.people.map((p) => [p.personId, { name: p.name, email: p.email }]))
  return previewCrmChange(
    {
      action: original.action === 'add_tag' ? 'remove_tag' : 'add_tag',
      personIds: okIds,
      tag: original.tag,
      request: `Undo ${original.id}`,
      undoOf: original.id,
    },
    createdBy,
    known,
  )
}

export async function listCrmChanges(limit = 50): Promise<CrmChange[]> {
  const rows = await col().find({}).sort({ createdAt: -1 }).limit(Math.min(200, limit)).toArray()
  return rows.map(({ _id, ...rest }) => rest as CrmChange)
}
