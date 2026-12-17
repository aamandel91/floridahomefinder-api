/**
 * Repliers listing webhooks -> Elasticsearch.
 *
 * Repliers POSTs listing.created / listing.updated / listing.deleted to
 * /api/webhooks/repliers?sub=<subscription id>. The receiver only stores
 * { mlsNumber, boardId } and answers 200 (Repliers wants ~200-500 ms and never
 * retries). This job drains those rows every minute: deletes come out of ES,
 * changes are re-read from Repliers 100 per call and upserted. Repliers does
 * not retry a missed delivery, so the /cron/listings-sync catch-up runs stay.
 */
import config from '../config.js'
import { RepliersWebhookEventModel, RepliersWebhookSubscriptionModel } from '../models/RepliersWebhook.js'
import { adminSettingsService, elasticsearchListingsService, repliersListings } from './instances.js'
import { ES_SYNC_FIELDS, after429, boundsToMapParam, isListingExcluded } from '../lib/esListingSync.js'
import { RplStatus } from '../types/repliers.js'
import type { RplListingsSingle } from './repliers/listings.js'

export { eventNameFromBody, listingRefsFromBody, secretsMatch } from '../lib/repliersWebhookPayload.js'

export const LISTING_WEBHOOK_EVENTS = ['listing.created', 'listing.updated', 'listing.deleted'] as const
const LISTING_EVENT_RE = /^listing\./

/** A handshake is only accepted this soon after we asked Repliers for the subscription. */
const HANDSHAKE_WINDOW_MS = 15 * 60_000

/**
 * Subscribe to every listing event Repliers does not have yet. Each event gets
 * its own target URL (Repliers wants them unique), carrying our row id so the
 * handshake lands on the right row.
 */
export async function registerListingWebhooks(receiverUrl: string): Promise<Array<Record<string, unknown>>> {
  const results: Array<Record<string, unknown>> = []
  for (const event of LISTING_WEBHOOK_EVENTS) {
    const existing = await RepliersWebhookSubscriptionModel.findOne({ event, active: true }).lean()
    if (existing) {
      results.push({ event, ok: true, note: 'already subscribed', webhookId: existing.webhookId })
      continue
    }
    const row = await RepliersWebhookSubscriptionModel.create({
      webhookId: 0, event, targetUrl: 'pending', hookSecret: '', active: false,
    })
    const url = new URL(receiverUrl)
    url.searchParams.set('sub', String(row._id))
    row.targetUrl = url.toString()
    await row.save()
    // Repliers calls the handshake during this request, so the row must exist first.
    const resp = await fetch(`${config.repliers.base_url}/webhooks`, {
      method: 'POST',
      headers: { 'REPLIERS-API-KEY': config.repliers.api_key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ event, target_url: row.targetUrl }),
    })
    const text = await resp.text()
    if (!resp.ok) {
      await RepliersWebhookSubscriptionModel.deleteOne({ _id: row._id })
      results.push({ event, ok: false, status: resp.status, error: text.slice(0, 300) })
      continue
    }
    let data: Record<string, unknown> = {}
    try { data = JSON.parse(text) as Record<string, unknown> } catch { /* keep {} */ }
    const fresh = await RepliersWebhookSubscriptionModel.findById(row._id)
    if (fresh) {
      fresh.webhookId = Number(data['id'] ?? data['webhookId'] ?? 0)
      await fresh.save()
    }
    results.push({ event, ok: true, webhookId: fresh?.webhookId ?? null, active: fresh?.active ?? false })
  }
  return results
}

/** Handshake: store the secret on the pending row named in ?sub=. */
export async function acceptHandshake(subId: string | undefined, secret: string): Promise<boolean> {
  if (!subId || !/^[a-f0-9]{24}$/.test(subId)) return false
  const row = await RepliersWebhookSubscriptionModel.findById(subId)
  if (!row || row.hookSecret) return false
  if (Date.now() - new Date(row.createdAt).getTime() > HANDSHAKE_WINDOW_MS) return false
  row.hookSecret = secret
  row.active = true
  await row.save()
  return true
}

export interface ListingWebhookRunResult {
  events: number
  upserted: number
  unchanged: number
  deleted: number
  notFound: number
  failed: number
}

/** Drain stored listing events into ES. */
export async function processListingWebhookEvents(limit = 2000): Promise<ListingWebhookRunResult> {
  const result: ListingWebhookRunResult = { events: 0, upserted: 0, unchanged: 0, deleted: 0, notFound: 0, failed: 0 }
  const events = await RepliersWebhookEventModel.find({ status: 'received', event: LISTING_EVENT_RE })
    .sort({ createdAt: 1 })
    .limit(limit)
    .lean()
  if (events.length === 0) return result
  const ids = events.map((e) => e._id)
  await RepliersWebhookEventModel.updateMany({ _id: { $in: ids }, status: 'received' }, { $set: { status: 'processing' } })
  result.events = events.length

  // Last event per listing wins (a delete then a re-list ends up listed).
  const boards = new Set<number>(config.settings.defaults.boardId)
  const latest = new Map<string, { mlsNumber: string; boardId: number; deleted: boolean }>()
  for (const e of events) {
    const p = e.payload as { mlsNumber?: string; boardId?: number | null }
    if (!p.mlsNumber) continue
    // No boardId in the body: look the number up on both of our boards.
    for (const boardId of p.boardId ? [p.boardId] : [...boards]) {
      if (!boards.has(boardId)) continue
      latest.set(`${p.mlsNumber}-${boardId}`, {
        mlsNumber: p.mlsNumber, boardId, deleted: e.event === 'listing.deleted',
      })
    }
  }

  let mapParam: string | undefined
  let excludePolygon: [number, number][][] | null = null
  try {
    const area = await adminSettingsService.getSearchAreaConfig()
    if (area.bounds) mapParam = boundsToMapParam(area.bounds)
    excludePolygon = area.excludePolygon ?? null
  } catch {
    // Same as listings-sync: go on without the area scope.
  }

  let error: string | undefined
  try {
    const toFetch = new Map<number, string[]>()
    for (const ref of latest.values()) {
      if (ref.deleted) {
        await elasticsearchListingsService.deleteListing(ref.mlsNumber, ref.boardId)
        result.deleted++
      } else {
        const list = toFetch.get(ref.boardId) ?? []
        list.push(ref.mlsNumber)
        toFetch.set(ref.boardId, list)
      }
    }
    for (const [boardId, mlsNumbers] of toFetch) {
      for (let i = 0; i < mlsNumbers.length; i += 100) {
        const chunk = mlsNumbers.slice(i, i + 100)
        const res = await after429(() => repliersListings.search({
          boardId: [boardId],
          mlsNumber: chunk,
          status: [RplStatus.A, RplStatus.U],
          ...(mapParam ? { map: mapParam } : {}),
          resultsPerPage: 100,
          listings: true,
          fields: ES_SYNC_FIELDS,
        } as unknown as Parameters<typeof repliersListings.search>[0]))
        const listings = (res.listings || []) as RplListingsSingle[]
        result.notFound += chunk.length - listings.length
        const kept = listings.filter((l) => !isListingExcluded(l, excludePolygon))
        const out = await elasticsearchListingsService.bulkUpsert(kept.map((l) => ({ ...l, boardId })))
        result.upserted += out.indexed
        result.unchanged += out.unchanged
        if (i + 100 < mlsNumbers.length) await new Promise((r) => setTimeout(r, 300))
      }
    }
  } catch (err: unknown) {
    error = err instanceof Error ? err.message : String(err)
  }

  // On failure the catch-up sync copies these listings later; nothing is re-queued.
  await RepliersWebhookEventModel.updateMany(
    { _id: { $in: ids } },
    { $set: { status: error ? 'failed' : 'processed', processedAt: new Date(), ...(error ? { error } : {}) } },
  )
  if (error) result.failed = events.length
  return result
}

/** Subscriptions and the last day's event counts, for the admin / a quick check. */
export async function listingWebhookStatus(): Promise<Record<string, unknown>> {
  const since = new Date(Date.now() - 24 * 60 * 60_000)
  const [subs, counts, oldestWaiting] = await Promise.all([
    RepliersWebhookSubscriptionModel.find().sort({ createdAt: -1 }).lean(),
    RepliersWebhookEventModel.aggregate<{ _id: { event: string; status: string }; n: number }>([
      { $match: { createdAt: { $gte: since } } },
      { $group: { _id: { event: '$event', status: '$status' }, n: { $sum: 1 } } },
    ]),
    RepliersWebhookEventModel.findOne({ status: 'received' }).sort({ createdAt: 1 }).lean(),
  ])
  return {
    subscriptions: subs.map((s) => ({
      id: String(s._id), event: s.event, webhookId: s.webhookId, active: s.active,
      targetUrl: s.targetUrl, hasSecret: !!s.hookSecret, lastEventAt: s.lastEventAt ?? null, createdAt: s.createdAt,
    })),
    last24h: counts.map((c) => ({ event: c._id.event, status: c._id.status, count: c.n })),
    oldestWaitingAt: oldestWaiting?.createdAt ?? null,
  }
}
