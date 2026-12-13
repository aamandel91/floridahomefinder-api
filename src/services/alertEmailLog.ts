import mongoose from 'mongoose'

/**
 * One record per saved-search alert email, so agents can see "N emails sent"
 * with opens and clicks per email (SureSend widget, admin).
 *
 * Opens and clicks arrive through the existing engagement pixel / click token
 * (campaign `digest:<searchId>`); they are attributed to the newest email for
 * that search and recipient sent before the event. Opens are a soft signal:
 * Apple Mail Privacy and link scanners fetch pixels, so clicks matter most.
 */

export const ALERT_EMAIL_LOG_COLLECTION = 'alert_email_log'

export type AlertEmailLogEntry = {
  searchId: string
  userId?: string
  email: string
  subject: string
  mlsNumbers: string[]
  tier?: string
  messageId?: string | null
  sentAt: Date
  opens: number
  clicks: number
  firstOpenAt?: Date
  lastOpenAt?: Date
  lastClickAt?: Date
  clickedMlsNumbers: string[]
}

function col(): mongoose.mongo.Collection<AlertEmailLogEntry> {
  const db = mongoose.connection.db
  if (!db) throw new Error('Database not connected')
  return db.collection<AlertEmailLogEntry>(ALERT_EMAIL_LOG_COLLECTION)
}

let indexesEnsured = false
async function ensureIndexes(): Promise<void> {
  if (indexesEnsured) return
  await col().createIndex({ searchId: 1, sentAt: -1 })
  await col().createIndex({ email: 1, sentAt: -1 })
  // Keep two years of history.
  await col().createIndex({ sentAt: 1 }, { expireAfterSeconds: 730 * 24 * 60 * 60 })
  indexesEnsured = true
}

export async function logAlertEmail(
  entry: Omit<AlertEmailLogEntry, 'opens' | 'clicks' | 'clickedMlsNumbers'>,
): Promise<void> {
  await ensureIndexes()
  await col().insertOne({ ...entry, opens: 0, clicks: 0, clickedMlsNumbers: [] })
}

/** `digest:<24-hex>` → search id. */
export function searchIdFromCampaign(campaign: string | undefined): string | null {
  const m = /^digest:([a-f0-9]{24})$/i.exec(campaign || '')
  return m ? m[1] : null
}

/** Attribute an open or click to the newest email for that search + recipient. */
export async function recordAlertEngagement(input: {
  kind: 'open' | 'click'
  email: string
  campaign?: string
  mlsNumber?: string
  at?: Date
}): Promise<string | null> {
  const searchId = searchIdFromCampaign(input.campaign)
  if (!searchId) return null
  const at = input.at ?? new Date()
  await ensureIndexes()
  const latest = await col().findOne(
    { searchId, email: input.email.toLowerCase(), sentAt: { $lte: at } },
    { sort: { sentAt: -1 }, projection: { _id: 1, firstOpenAt: 1 } },
  )
  if (!latest) return searchId
  if (input.kind === 'open') {
    await col().updateOne(
      { _id: latest._id },
      {
        $inc: { opens: 1 },
        $set: { lastOpenAt: at, ...(latest.firstOpenAt ? {} : { firstOpenAt: at }) },
      },
    )
  } else {
    await col().updateOne(
      { _id: latest._id },
      {
        $inc: { clicks: 1 },
        $set: { lastClickAt: at },
        ...(input.mlsNumber ? { $addToSet: { clickedMlsNumbers: input.mlsNumber } } : {}),
      },
    )
  }
  return searchId
}

export type AlertEmailStats = {
  emailsSent: number
  opens: number
  clicks: number
  lastOpenedAt?: Date
  lastClickedAt?: Date
}

/** Totals per search id. */
export async function alertEmailStats(
  searchIds: string[],
): Promise<Map<string, AlertEmailStats>> {
  const out = new Map<string, AlertEmailStats>()
  if (!searchIds.length) return out
  const rows = await col()
    .aggregate<{
      _id: string
      emailsSent: number
      opens: number
      clicks: number
      lastOpenedAt?: Date
      lastClickedAt?: Date
    }>([
      { $match: { searchId: { $in: searchIds } } },
      {
        $group: {
          _id: '$searchId',
          emailsSent: { $sum: 1 },
          opens: { $sum: '$opens' },
          clicks: { $sum: '$clicks' },
          lastOpenedAt: { $max: '$lastOpenAt' },
          lastClickedAt: { $max: '$lastClickAt' },
        },
      },
    ])
    .toArray()
  for (const r of rows) {
    out.set(r._id, {
      emailsSent: r.emailsSent,
      opens: r.opens,
      clicks: r.clicks,
      ...(r.lastOpenedAt ? { lastOpenedAt: r.lastOpenedAt } : {}),
      ...(r.lastClickedAt ? { lastClickedAt: r.lastClickedAt } : {}),
    })
  }
  return out
}

/** Newest-first email history for one search. */
export async function alertEmailHistory(
  searchId: string,
  limit = 50,
): Promise<AlertEmailLogEntry[]> {
  return col()
    .find({ searchId }, { projection: { _id: 0 } })
    .sort({ sentAt: -1 })
    .limit(limit)
    .toArray()
}
