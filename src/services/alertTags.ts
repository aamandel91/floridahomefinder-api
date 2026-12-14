/** Alert tags in SureSend; rules live in lib/alertTagRules.ts. */
import { SavedSearchModel } from '../models/SavedSearch.js'
import { trackLeadActivitySafe } from './leadActivity.js'
import { bouncedTagActivity, savedSearchTagActivity, unsubscribedTagActivity } from '../lib/alertTagRules.js'

export async function tagSavedSearch(email: string, searchName: string): Promise<void> {
  await trackLeadActivitySafe(savedSearchTagActivity(email, searchName))
}

export async function tagUnsubscribed(email: string, searchName?: string): Promise<void> {
  await trackLeadActivitySafe(unsubscribedTagActivity(email, searchName))
}

/** A hard bounce stops the lead's active site alerts and tags them once. */
export async function stopAlertsForBounce(email: string, reason: string): Promise<number> {
  const lower = email.trim().toLowerCase()
  if (!lower) return 0
  const res = await SavedSearchModel.updateMany(
    { email: lower, deliveryMode: 'site_digest', deliveryStatus: 'active' },
    { $set: { deliveryStatus: 'paused', pausedReason: 'bounced' } },
  )
  if (res.modifiedCount > 0) await trackLeadActivitySafe(bouncedTagActivity(lower, reason))
  return res.modifiedCount
}
