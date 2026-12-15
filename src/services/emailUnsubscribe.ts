import { signEngagementToken } from '../lib/emailEngagementToken.js'
import { ALL_EMAILS_CAMPAIGN, siteUrl } from './emailLayout.js'

/** One-click, no sign-in link that stops every marketing email (CAN-SPAM). */
export function unsubscribeAllUrl(email: string): string {
  const token = signEngagementToken({ email, purpose: 'stop', campaign: ALL_EMAILS_CAMPAIGN, ttlDays: 400 })
  return `${siteUrl()}/backend/saved-search-alerts/stop/${encodeURIComponent(token)}`
}
