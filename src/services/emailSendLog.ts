import mongoose from 'mongoose'

/**
 * One record per non-alert email the site sends (home value updates for
 * now), so the admin Emails page can show sends and opens. Saved-search
 * alerts have their own log (alertEmailLog.ts).
 *
 * Opens come through the shared engagement pixel with campaign
 * `<type>:<refId>` and count on the newest email for that ref + recipient.
 */
export const EMAIL_SEND_LOG_COLLECTION = 'email_send_log'

export type EmailSendType = 'home_value'

export type EmailSendLogEntry = {
  type: EmailSendType
  refId: string
  email: string
  subject: string
  isUpdate?: boolean
  messageId?: string | null
  sentAt: Date
  opens: number
  firstOpenAt?: Date
}

function col(): mongoose.mongo.Collection<EmailSendLogEntry> {
  const db = mongoose.connection.db
  if (!db) throw new Error('Database not connected')
  return db.collection<EmailSendLogEntry>(EMAIL_SEND_LOG_COLLECTION)
}

let indexesEnsured = false
async function ensureIndexes(): Promise<void> {
  if (indexesEnsured) return
  await col().createIndex({ type: 1, sentAt: -1 })
  await col().createIndex({ refId: 1, email: 1, sentAt: -1 })
  await col().createIndex({ sentAt: 1 }, { expireAfterSeconds: 730 * 24 * 60 * 60 })
  indexesEnsured = true
}

export function sendCampaign(type: EmailSendType, refId: string): string {
  return `${type}:${refId}`
}

export async function logEmailSend(
  entry: Omit<EmailSendLogEntry, 'opens'>,
): Promise<void> {
  await ensureIndexes()
  await col().insertOne({ ...entry, email: entry.email.toLowerCase(), opens: 0 })
}

/** `home_value:<24-hex>` → its type and ref id. */
export function parseSendCampaign(
  campaign: string | undefined,
): { type: EmailSendType; refId: string } | null {
  const m = /^(home_value):([a-f0-9]{24})$/i.exec(campaign || '')
  return m ? { type: m[1] as EmailSendType, refId: m[2]! } : null
}

export async function recordSendOpen(input: {
  email: string
  campaign?: string
  at?: Date
}): Promise<void> {
  const parsed = parseSendCampaign(input.campaign)
  if (!parsed) return
  const at = input.at ?? new Date()
  await ensureIndexes()
  const latest = await col().findOne(
    { refId: parsed.refId, email: input.email.toLowerCase(), sentAt: { $lte: at } },
    { sort: { sentAt: -1 }, projection: { _id: 1, firstOpenAt: 1 } },
  )
  if (!latest) return
  await col().updateOne(
    { _id: latest._id },
    { $inc: { opens: 1 }, ...(latest.firstOpenAt ? {} : { $set: { firstOpenAt: at } }) },
  )
}

export async function emailSendRows(
  type: EmailSendType,
  since: Date,
  limit: number,
): Promise<EmailSendLogEntry[]> {
  return col()
    .find({ type, sentAt: { $gte: since } }, { projection: { _id: 0 } })
    .sort({ sentAt: -1 })
    .limit(limit)
    .toArray()
}

export async function emailSendTotals(
  type: EmailSendType,
  since: Date,
): Promise<{ sent: number; opened: number }> {
  const [row] = await col()
    .aggregate<{ sent: number; opened: number }>([
      { $match: { type, sentAt: { $gte: since } } },
      {
        $group: {
          _id: null,
          sent: { $sum: 1 },
          opened: { $sum: { $cond: [{ $gt: ['$opens', 0] }, 1, 0] } },
        },
      },
    ])
    .toArray()
  return { sent: row?.sent ?? 0, opened: row?.opened ?? 0 }
}
