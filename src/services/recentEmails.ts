import mongoose from 'mongoose'

import { easternParts, TIMING_RULES } from './alertTiming.js'

/**
 * When each address last got an email from us, so a lead's emails never land
 * close together (Andy 2026-12-17: at least 2 hours apart). SendGridService
 * records every send; the open house, sold homes, home value and daily
 * saved search alert runs wait while an address got one in the last 2 hours
 * (catching up in a later run the same day). Instant alerts never wait.
 * Entries expire after a day.
 */
export const RECENT_EMAILS_COLLECTION = 'recent_emails'
export const EMAIL_GAP_MS = 2 * 3_600_000

type Entry = { _id: string; at: Date }

function col(): mongoose.mongo.Collection<Entry> | null {
  const db = mongoose.connection.db
  return db ? db.collection<Entry>(RECENT_EMAILS_COLLECTION) : null
}

let indexEnsured = false

/** Records a send to `email` (never throws). */
export async function recordEmailSent(email: string, at = new Date()): Promise<void> {
  const c = col()
  if (!c || !email) return
  try {
    if (!indexEnsured) {
      await c.createIndex({ at: 1 }, { expireAfterSeconds: 24 * 3600 })
      indexEnsured = true
    }
    await c.updateOne({ _id: email.trim().toLowerCase() }, { $set: { at } }, { upsert: true })
  } catch {
    // Spacing is a nicety; never block or fail an email over it.
  }
}

/** The addresses among `emails` that got an email within the gap before `now`. */
export async function recentlyEmailed(emails: string[], now = new Date(), gapMs = EMAIL_GAP_MS): Promise<Set<string>> {
  const c = col()
  const list = [...new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean))]
  if (!c || !list.length) return new Set()
  const rows = await c.find({ _id: { $in: list }, at: { $gt: new Date(now.getTime() - gapMs) } }, { projection: { _id: 1 } }).toArray()
  return new Set(rows.map((r) => r._id))
}

/** The last hour (Eastern) a job with this default hour runs in a day. */
export function lastRunHour(defaultHour: number): number {
  return Math.max(defaultHour, TIMING_RULES.latestHour)
}

/**
 * Drops rows whose address got an email in the last 2 hours; they wait for a
 * later run. The day's last run (`lastHour`) sends anyway, so nothing is lost.
 */
export async function spacedOut<T extends { email?: string | null }>(rows: T[], now: Date, lastHour: number): Promise<T[]> {
  if (!rows.length || easternParts(now).hour >= lastHour) return rows
  const recent = await recentlyEmailed(rows.map((r) => String(r.email || '')), now)
  return rows.filter((r) => !recent.has(String(r.email || '').trim().toLowerCase()))
}
