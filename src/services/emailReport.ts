import mongoose from 'mongoose'

import { ALERT_EMAIL_LOG_COLLECTION, type AlertEmailLogEntry } from './alertEmailLog.js'
import { emailSendRows, emailSendTotals } from './emailSendLog.js'
import { SavedSearchModel } from '../models/SavedSearch.js'

/**
 * Admin Emails page: how the automated emails perform over the last N days.
 * Opens are a soft signal (Apple Mail Privacy and link scanners load the
 * pixel); clicks are the real one. Delivered / bounced would need SendGrid's
 * Event Webhook, which isn't connected.
 */

export type EmailKind = 'saved_search' | 'auto_search' | 'home_value'
export type EmailTotals = { sent: number; opened: number; clicked: number | null }
export type EmailRow = {
  kind: EmailKind
  email: string
  subject: string
  sentAt: Date
  opens: number
  clicks: number | null
}
export type EmailReport = {
  days: number
  totals: Record<EmailKind, EmailTotals>
  recent: EmailRow[]
}

const MAX_ALERT_ROWS = 20_000

export async function buildEmailReport(daysRaw: number, recentLimit = 100): Promise<EmailReport> {
  const days = Math.min(90, Math.max(1, Math.round(daysRaw) || 7))
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000)

  const db = mongoose.connection.db
  if (!db) throw new Error('Database not connected')
  const alerts = await db
    .collection<AlertEmailLogEntry>(ALERT_EMAIL_LOG_COLLECTION)
    .find(
      { sentAt: { $gte: since } },
      { projection: { _id: 0, searchId: 1, email: 1, subject: 1, sentAt: 1, opens: 1, clicks: 1 } },
    )
    .sort({ sentAt: -1 })
    .limit(MAX_ALERT_ROWS)
    .toArray()

  const ids = [...new Set(alerts.map((a) => a.searchId))].filter((id) =>
    mongoose.isValidObjectId(id),
  )
  const auto = new Set(
    (
      await SavedSearchModel.find({ _id: { $in: ids }, autoManaged: true })
        .select({ _id: 1 })
        .lean()
    ).map((d) => String(d._id)),
  )

  const totals: Record<EmailKind, EmailTotals> = {
    saved_search: { sent: 0, opened: 0, clicked: 0 },
    auto_search: { sent: 0, opened: 0, clicked: 0 },
    home_value: { sent: 0, opened: 0, clicked: null },
  }
  const recent: EmailRow[] = []
  for (const a of alerts) {
    const kind: EmailKind = auto.has(a.searchId) ? 'auto_search' : 'saved_search'
    const t = totals[kind]
    t.sent += 1
    if (a.opens > 0) t.opened += 1
    if (a.clicks > 0) t.clicked = (t.clicked ?? 0) + 1
    if (recent.length < recentLimit) {
      recent.push({ kind, email: a.email, subject: a.subject, sentAt: a.sentAt, opens: a.opens, clicks: a.clicks })
    }
  }

  const hv = await emailSendTotals('home_value', since)
  totals.home_value = { sent: hv.sent, opened: hv.opened, clicked: null }
  for (const r of await emailSendRows('home_value', since, recentLimit)) {
    recent.push({ kind: 'home_value', email: r.email, subject: r.subject, sentAt: r.sentAt, opens: r.opens, clicks: null })
  }

  recent.sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())
  return { days, totals, recent: recent.slice(0, recentLimit) }
}
