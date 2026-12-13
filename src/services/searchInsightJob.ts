/**
 * Daily "What they're looking for" SureSend notes. For each buyer who viewed
 * homes in the last day: rebuild their profile from 90 days of views,
 * favorites and active saved searches; post a first note, or a "what
 * changed" note when the picture shifts. At most one note a day per buyer.
 */
import mongoose, { Schema } from 'mongoose'
import { LeadViewEventModel } from '../models/LeadViewEvent.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { SavedSearchModel } from '../models/SavedSearch.js'
import { RplStatus } from '../types/repliers.js'
import type { RplListingsSearchDto } from '../validate/listings.js'
import { listingsService } from './instances.js'
import { createNoteForPerson, findPersonIdByEmail } from './suresend.js'
import {
  buildInsightProfile,
  insightChanges,
  insightSummary,
  listingFacts,
  type InsightProfile,
  type InsightSignal,
  type ListingFacts,
} from './searchInsight.js'

const DAY_MS = 24 * 60 * 60 * 1000
const LOOKBACK_DAYS = 90
const MAX_HOMES = 60
export const INSIGHT_NOTE_SUBJECT = "What they're looking for"

type InsightDoc = {
  userId: mongoose.Types.ObjectId
  email: string
  profile: InsightProfile
  lastNoteAt?: Date
}

const SearchInsightModel =
  (mongoose.models['SearchInsight'] as mongoose.Model<InsightDoc>) ||
  mongoose.model<InsightDoc>(
    'SearchInsight',
    new Schema<InsightDoc>(
      {
        userId: { type: Schema.Types.ObjectId, required: true, unique: true },
        email: { type: String, required: true },
        profile: { type: Schema.Types.Mixed, required: true },
        lastNoteAt: { type: Date },
      },
      { timestamps: true, collection: 'search_insights' },
    ),
  )

async function fetchFacts(mlsNumbers: string[]): Promise<Map<string, ListingFacts>> {
  const out = new Map<string, ListingFacts>()
  for (let i = 0; i < mlsNumbers.length; i += 50) {
    const chunk = mlsNumbers.slice(i, i + 50)
    const result = (await listingsService.search({
      mlsNumber: chunk,
      status: [RplStatus.A, RplStatus.U],
      resultsPerPage: chunk.length,
      listings: true,
      fields: 'raw.PoolPrivateYN,raw.WaterfrontYN',
    } as RplListingsSearchDto)) as { listings?: Record<string, unknown>[] }
    for (const raw of result.listings || []) {
      const f = listingFacts(raw)
      if (f) out.set(f.mlsNumber, f)
    }
  }
  return out
}

type Favorite = { mlsNumber?: string; savedAt?: string | Date }

export async function refreshSearchInsight(
  userId: mongoose.Types.ObjectId,
  now = new Date(),
): Promise<'noted' | 'unchanged' | 'too_little' | 'no_crm' | 'skipped'> {
  const user = await SiteUserModel.findById(userId, { email: 1, favorites: 1 }).lean()
  if (!user?.email) return 'skipped'
  const since = new Date(now.getTime() - LOOKBACK_DAYS * DAY_MS)

  const views = await LeadViewEventModel.find(
    { userId, forRent: false, viewedAt: { $gte: since } },
    { mlsNumber: 1, viewedAt: 1 },
  )
    .sort({ viewedAt: -1 })
    .limit(500)
    .lean()
  const signals: InsightSignal[] = views.map((v) => ({ mlsNumber: v.mlsNumber, at: v.viewedAt }))
  for (const f of (user.favorites || []) as Favorite[]) {
    if (!f?.mlsNumber) continue
    const at = f.savedAt ? new Date(f.savedAt) : now
    if (at >= since) signals.push({ mlsNumber: String(f.mlsNumber), at, favorite: true })
  }

  const recentHomes = [...new Set(signals.sort((a, b) => b.at.getTime() - a.at.getTime()).map((s) => s.mlsNumber))]
    .slice(0, MAX_HOMES)
  const keep = new Set(recentHomes)
  const facts = await fetchFacts(recentHomes)
  const searches = await SavedSearchModel.find(
    { userId, deliveryMode: 'site_digest', deliveryStatus: 'active', autoManaged: { $ne: true } },
    { filters: 1 },
  ).lean()

  const profile = buildInsightProfile(
    signals.filter((s) => keep.has(s.mlsNumber)),
    facts,
    searches.map((s) => (s.filters || {}) as Record<string, unknown>),
    now,
  )
  if (!profile) return 'too_little'

  const existing = await SearchInsightModel.findOne({ userId }).lean()
  let body: string
  if (!existing) {
    body = insightSummary(profile)
  } else {
    if (existing.lastNoteAt && now.getTime() - existing.lastNoteAt.getTime() < 20 * 60 * 60 * 1000) {
      return 'unchanged'
    }
    const changes = insightChanges(existing.profile, profile)
    if (!changes.length) return 'unchanged'
    body = `What changed:\n${changes.map((c) => `- ${c}`).join('\n')}\n\nNow:\n${insightSummary(profile)}`
  }

  const personId = await findPersonIdByEmail(user.email)
  if (!personId) return 'no_crm'
  await createNoteForPerson(personId, INSIGHT_NOTE_SUBJECT, body)
  await SearchInsightModel.updateOne(
    { userId },
    { $set: { email: user.email, profile, lastNoteAt: now } },
    { upsert: true },
  )
  return 'noted'
}

/** Buyers with a for-sale view in the last day. */
export async function processSearchInsights(limit: number, now = new Date()) {
  const userIds = (await LeadViewEventModel.distinct('userId', {
    forRent: false,
    viewedAt: { $gte: new Date(now.getTime() - DAY_MS) },
  })) as mongoose.Types.ObjectId[]
  const counts: Record<string, number> = { candidates: userIds.length, failed: 0 }
  for (const id of userIds.slice(0, limit)) {
    try {
      const result = await refreshSearchInsight(id, now)
      counts[result] = (counts[result] ?? 0) + 1
    } catch {
      counts['failed'] += 1
    }
  }
  return counts
}
