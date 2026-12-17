/**
 * Open house sign-in sheet setup from the MCP (Andy 2026-12-17). The website
 * owns the `open_house_listings` collection (same Atlas database); this writes
 * a record in the website's shape so /homes/<slug>/openhouse works at once.
 * A sheet ends on its own OPEN_HOUSE_HOURS after it starts.
 */
import mongoose from 'mongoose'
import { TeamMemberModel } from '../models/TeamMember.js'
import type { SureSendUser } from './suresend.js'

export const OPEN_HOUSE_HOURS = 48
const COLLECTION = 'open_house_listings'

export type OpenHouseAgentRecord = {
  id: string
  firstName: string
  lastName: string
  email?: string
  phone?: string
  headshotUrl?: string | null
  role?: string
}

export type OpenHouseRecord = {
  slug: string
  published: boolean
  publishedAt?: string
  expiresAt?: string
  updatedAt: string
  mlsNumber: string
  /** Street, city for the admin sign-ins list. */
  address?: string
  agent: OpenHouseAgentRecord
}

/** Pure: the record for a sheet that starts now. Exported for tests. */
export function startRecord(opts: {
  slug: string
  mlsNumber: string
  address?: string
  agent: OpenHouseAgentRecord
  now?: Date
}): OpenHouseRecord {
  const now = opts.now ?? new Date()
  return {
    slug: opts.slug,
    mlsNumber: opts.mlsNumber,
    published: true,
    publishedAt: now.toISOString(),
    expiresAt: new Date(now.getTime() + OPEN_HOUSE_HOURS * 3_600_000).toISOString(),
    updatedAt: now.toISOString(),
    ...(opts.address ? { address: opts.address } : {}),
    agent: opts.agent,
  }
}

/** A SureSend user as the sheet's host, with the team page photo and phone. */
export async function hostFromUser(user: SureSendUser): Promise<OpenHouseAgentRecord> {
  const email = user.email?.trim().toLowerCase()
  const member = email
    ? await TeamMemberModel.findOne({ email, active: true }).select({ headshotUrl: 1, phoneE164: 1 }).lean()
    : null
  return {
    id: user.id,
    firstName: user.firstName,
    lastName: user.lastName,
    ...(user.email || email ? { email: user.email || email } : {}),
    ...(user.phone || member?.phoneE164 ? { phone: user.phone || member?.phoneE164 || undefined } : {}),
    headshotUrl: member?.headshotUrl || null,
    role: user.roleType?.name || user.role,
  }
}

function collection() {
  const db = mongoose.connection.db
  if (!db) throw new Error('Database is not connected')
  return db.collection<OpenHouseRecord>(COLLECTION)
}

export async function getOpenHouseRecord(slug: string): Promise<OpenHouseRecord | null> {
  const doc = await collection().findOne({ slug })
  if (!doc) return null
  const { _id: _unused, ...rest } = doc as OpenHouseRecord & { _id?: unknown }
  return rest
}

export async function saveOpenHouseRecord(record: OpenHouseRecord): Promise<void> {
  await collection().updateOne({ slug: record.slug }, { $set: record }, { upsert: true })
}
