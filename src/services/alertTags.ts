/** Alert tags in SureSend; rules live in lib/alertTagRules.ts. */
import { SavedSearchModel } from '../models/SavedSearch.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { trackLeadActivitySafe } from './leadActivity.js'
import { bouncedTagActivity, savedSearchTagActivity, spamReportTagActivity, unsubscribedTagActivity } from '../lib/alertTagRules.js'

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

/**
 * A spam complaint stops the lead's active site alerts and all marketing email
 * (same flag as "Unsubscribe from all"), and tags them once.
 */
export async function stopEmailsForSpamReport(email: string): Promise<number> {
  const lower = email.trim().toLowerCase()
  if (!lower) return 0
  const searches = await SavedSearchModel.updateMany(
    { email: lower, deliveryMode: 'site_digest', deliveryStatus: 'active' },
    { $set: { deliveryStatus: 'paused', pausedReason: 'spam_report' } },
  )
  const user = await SiteUserModel.updateOne({ email: lower, emailOptOut: { $ne: true } }, { $set: { emailOptOut: true } })
  const changed = searches.modifiedCount + user.modifiedCount
  if (changed > 0) await trackLeadActivitySafe(spamReportTagActivity(lower))
  return searches.modifiedCount
}
