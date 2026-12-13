/**
 * Browser and phone push alerts for saved searches.
 *
 * Every 5 minutes from 7 AM to 10 PM Eastern: one Repliers call for the
 * newest listings, compared with the last run to find the new ones, then
 * matched in memory against each push-enabled buyer's active saved searches
 * (pushMatch.ts). One notification per buyer per run. Each home is pushed to
 * a buyer at most once. Off until VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY are set.
 */
import mongoose, { Schema } from 'mongoose'
import webpush from 'web-push'
import { SavedSearchModel } from '../models/SavedSearch.js'
import { RplStatus } from '../types/repliers.js'
import type { RplListingsSearchDto } from '../validate/listings.js'
import { tenant } from '../config/tenant.config.js'
import { listingsService } from './instances.js'
import { buildPushMatcher, inPushHours } from './pushMatch.js'

type SubDoc = {
  userId: mongoose.Types.ObjectId
  endpoint: string
  keys: { p256dh: string; auth: string }
  userAgent?: string
  lastSentAt?: Date
}

export const PushSubscriptionModel =
  (mongoose.models['PushSubscription'] as mongoose.Model<SubDoc>) ||
  mongoose.model<SubDoc>(
    'PushSubscription',
    new Schema<SubDoc>(
      {
        userId: { type: Schema.Types.ObjectId, required: true, index: true },
        endpoint: { type: String, required: true, unique: true },
        keys: { p256dh: { type: String, required: true }, auth: { type: String, required: true } },
        userAgent: { type: String },
        lastSentAt: { type: Date },
      },
      { timestamps: true, collection: 'push_subscriptions' },
    ),
  )

type SentDoc = { userId: mongoose.Types.ObjectId; mlsNumber: string; sentAt: Date }
const PushSentModel =
  (mongoose.models['PushSent'] as mongoose.Model<SentDoc>) ||
  mongoose.model<SentDoc>(
    'PushSent',
    (() => {
      const s = new Schema<SentDoc>(
        { userId: { type: Schema.Types.ObjectId, required: true }, mlsNumber: { type: String, required: true }, sentAt: { type: Date, default: Date.now } },
        { collection: 'push_sent' },
      )
      s.index({ userId: 1, mlsNumber: 1 }, { unique: true })
      s.index({ sentAt: 1 }, { expireAfterSeconds: 60 * 24 * 60 * 60 })
      return s
    })(),
  )

type FeedState = { _id: string; seen: string[] }
const FeedStateModel =
  (mongoose.models['PushFeedState'] as mongoose.Model<FeedState>) ||
  mongoose.model<FeedState>(
    'PushFeedState',
    new Schema<FeedState>({ _id: String, seen: [String] }, { collection: 'push_feed_state' }),
  )

export function vapidPublicKey(): string {
  return process.env['VAPID_PUBLIC_KEY'] || ''
}

function configured(): boolean {
  const pub = process.env['VAPID_PUBLIC_KEY']
  const priv = process.env['VAPID_PRIVATE_KEY']
  if (!pub || !priv) return false
  webpush.setVapidDetails(process.env['VAPID_SUBJECT'] || `mailto:notifications@${new URL(tenant.brand.siteUrl).hostname.replace(/^www\./, '')}`, pub, priv)
  return true
}

export async function saveSubscription(
  userId: string,
  sub: { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } },
  userAgent?: string,
) {
  const endpoint = typeof sub?.endpoint === 'string' ? sub.endpoint : ''
  const p256dh = typeof sub?.keys?.p256dh === 'string' ? sub.keys.p256dh : ''
  const auth = typeof sub?.keys?.auth === 'string' ? sub.keys.auth : ''
  if (!/^https:\/\//.test(endpoint) || !p256dh || !auth) throw new Error('Invalid subscription')
  await PushSubscriptionModel.updateOne(
    { endpoint },
    { $set: { userId: new mongoose.Types.ObjectId(userId), keys: { p256dh, auth }, userAgent: userAgent?.slice(0, 200) } },
    { upsert: true },
  )
}

export async function removeSubscription(userId: string, endpoint: string) {
  await PushSubscriptionModel.deleteOne({ userId: new mongoose.Types.ObjectId(userId), endpoint })
}

export async function pushStatus(userId: string) {
  return { devices: await PushSubscriptionModel.countDocuments({ userId: new mongoose.Types.ObjectId(userId) }) }
}

type Payload = { title: string; body: string; url: string; image?: string; tag?: string }

async function sendToUser(userId: mongoose.Types.ObjectId, payload: Payload): Promise<number> {
  const subs = await PushSubscriptionModel.find({ userId }).lean()
  let sent = 0
  for (const s of subs) {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: s.keys }, JSON.stringify(payload), { TTL: 6 * 60 * 60 })
      sent += 1
    } catch (err) {
      const code = (err as { statusCode?: number }).statusCode
      if (code === 404 || code === 410) await PushSubscriptionModel.deleteOne({ endpoint: s.endpoint })
    }
  }
  if (sent) await PushSubscriptionModel.updateMany({ userId }, { $set: { lastSentAt: new Date() } })
  return sent
}

/** Sends a test notification to the signed-in buyer's devices. */
export async function sendTestPush(userId: string): Promise<number> {
  if (!configured()) return 0
  return sendToUser(new mongoose.Types.ObjectId(userId), {
    title: 'Alerts are on',
    body: 'You will get a notification here when a new home matches your saved searches.',
    url: `${tenant.brand.siteUrl}/account/saved-searches`,
    tag: 'test',
  })
}

function addressLine(l: Record<string, unknown>): string {
  const a = (l['address'] || {}) as Record<string, unknown>
  const street = [a['streetNumber'], a['streetName'], a['streetSuffix']].filter(Boolean).join(' ')
  return [street, a['city']].filter(Boolean).join(', ')
}

const money = (n: unknown) => (Number(n) > 0 ? `$${Math.round(Number(n)).toLocaleString('en-US')}` : '')

function imageUrl(l: Record<string, unknown>): string | undefined {
  const first = Array.isArray(l['images']) ? l['images'][0] : undefined
  if (typeof first !== 'string') return undefined
  return first.startsWith('http') ? first : `https://cdn.repliers.io/${first}?class=medium`
}

export async function processPushAlerts(now = new Date()) {
  if (!configured()) return { skipped: 'no_vapid_keys' }
  if (!inPushHours(now)) return { skipped: 'quiet_hours' }

  const feed = (await listingsService.search({
    status: [RplStatus.A],
    type: 'sale',
    sortBy: 'createdOnDesc',
    resultsPerPage: 100,
    listings: true,
  } as unknown as RplListingsSearchDto)) as { listings?: Record<string, unknown>[] }
  const listings = (feed.listings || []).filter((l) => typeof l['mlsNumber'] === 'string')
  const state = await FeedStateModel.findById('newest').lean()
  await FeedStateModel.updateOne(
    { _id: 'newest' },
    { $set: { seen: [...new Set([...listings.map((l) => String(l['mlsNumber'])), ...(state?.seen || [])])].slice(0, 500) } },
    { upsert: true },
  )
  if (!state) return { baseline: listings.length }
  const seen = new Set(state.seen)
  const fresh = listings.filter((l) => !seen.has(String(l['mlsNumber'])))
  if (!fresh.length) return { fresh: 0 }

  const userIds = await PushSubscriptionModel.distinct('userId')
  const searches = await SavedSearchModel.find(
    { userId: { $in: userIds }, deliveryMode: 'site_digest', deliveryStatus: 'active', pausedReason: { $in: [null, ''] } },
    { userId: 1, name: 1, filters: 1, polygons: 1 },
  ).lean()

  const byUser = new Map<string, { userId: mongoose.Types.ObjectId; hits: Array<{ l: Record<string, unknown>; searchId: string; name: string }> }>()
  for (const s of searches) {
    const match = buildPushMatcher((s.filters || {}) as Record<string, unknown>, (s.polygons || []) as never)
    if (!match) continue
    for (const l of fresh) {
      if (!match(l)) continue
      const key = String(s.userId)
      const entry = byUser.get(key) ?? { userId: s.userId as mongoose.Types.ObjectId, hits: [] }
      if (!entry.hits.some((h) => h.l['mlsNumber'] === l['mlsNumber'])) entry.hits.push({ l, searchId: String(s._id), name: s.name })
      byUser.set(key, entry)
    }
  }

  let notified = 0
  for (const { userId, hits } of byUser.values()) {
    const already = new Set(
      (await PushSentModel.find({ userId, mlsNumber: { $in: hits.map((h) => String(h.l['mlsNumber'])) } }, { mlsNumber: 1 }).lean()).map((d) => d.mlsNumber),
    )
    const todo = hits.filter((h) => !already.has(String(h.l['mlsNumber'])))
    if (!todo.length) continue
    const first = todo[0]
    const payload: Payload =
      todo.length === 1
        ? {
            title: `New listing: ${money(first.l['listPrice'])}`.trim(),
            body: `${addressLine(first.l)} matches "${first.name}"`,
            url: `${tenant.brand.siteUrl}/listing/${encodeURIComponent(String(first.l['mlsNumber']))}`,
            image: imageUrl(first.l),
            tag: `listing-${first.l['mlsNumber']}`,
          }
        : {
            title: `${todo.length} new homes for you`,
            body: `Starting with ${addressLine(first.l)} (${money(first.l['listPrice'])}), matching "${first.name}"`,
            url: `${tenant.brand.siteUrl}/account/saved-searches/${first.searchId}`,
            image: imageUrl(first.l),
            tag: `search-${first.searchId}`,
          }
    if ((await sendToUser(userId, payload)) > 0) {
      notified += 1
      await PushSentModel.insertMany(
        todo.map((h) => ({ userId, mlsNumber: String(h.l['mlsNumber']) })),
        { ordered: false },
      ).catch(() => undefined)
    }
  }
  return { fresh: fresh.length, buyers: byUser.size, notified }
}
