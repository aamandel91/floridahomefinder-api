/**
 * SureSend tags for search alerts, matching Ruuster's CRM tags
 * (help.ruuster.com/agents/tags-passed-via-crm-integrations):
 *   appSavedSearch                    -> Website Saved Search
 *   ruuster_e-alert_user_unsubscribed -> Website Alerts Unsubscribed
 *   ruuster_e-alert_auto_unsubscribed -> Website Alerts Bounced
 * plus FHF's own Website Alerts Spam Report (buyer marked an email as spam).
 */
import crypto from 'node:crypto'
import type { LeadActivity } from '../services/leadActivity.js'

export const SAVED_SEARCH_TAG = 'Website Saved Search'
export const ALERTS_UNSUBSCRIBED_TAG = 'Website Alerts Unsubscribed'
export const ALERTS_BOUNCED_TAG = 'Website Alerts Bounced'
export const ALERTS_SPAM_REPORT_TAG = 'Website Alerts Spam Report'

export function savedSearchTagActivity(email: string, searchName: string): LeadActivity {
  return {
    email,
    ruusterEvent: 'lead.saved_search_created',
    tags: [SAVED_SEARCH_TAG],
    metadata: { source: 'website_saved_search', searchName },
  }
}

export function unsubscribedTagActivity(email: string, searchName?: string): LeadActivity {
  return {
    email,
    ruusterEvent: 'lead.alert_unsubscribed',
    tags: [ALERTS_UNSUBSCRIBED_TAG],
    metadata: { source: 'website_alert_unsubscribe', ...(searchName ? { searchName } : {}) },
  }
}

export function bouncedTagActivity(email: string, reason: string): LeadActivity {
  return {
    email,
    ruusterEvent: 'lead.alert_auto_unsubscribed',
    tags: [ALERTS_BOUNCED_TAG],
    note: {
      subject: 'Website alerts stopped: email bounced',
      body: `FHF stopped this lead's search alert emails because the address bounced (${reason}). Fix the email, then turn the alerts back on.`,
    },
  }
}

export function spamReportTagActivity(email: string): LeadActivity {
  return {
    email,
    ruusterEvent: 'lead.alert_auto_unsubscribed',
    tags: [ALERTS_SPAM_REPORT_TAG],
    note: {
      subject: 'Website emails stopped: marked as spam',
      body: 'This lead marked a FloridaHomeFinder email as spam, so FHF stopped their search alerts and marketing emails. SendGrid also blocks further email to this address. Reach out by phone or text instead.',
    },
  }
}

export function verifySendgridSignature(
  publicKeyBase64: string,
  payload: Buffer,
  signatureBase64: string,
  timestamp: string,
): boolean {
  try {
    const key = crypto.createPublicKey({
      key: Buffer.from(publicKeyBase64, 'base64'),
      format: 'der',
      type: 'spki',
    })
    const verifier = crypto.createVerify('sha256')
    verifier.update(timestamp)
    verifier.update(payload)
    verifier.end()
    return verifier.verify(key, Buffer.from(signatureBase64, 'base64'))
  } catch {
    return false
  }
}

export type SgEvent = { email?: string; event?: string; reason?: string; type?: string }

/** Hard bounces (and drops of known-bounced addresses) stop alerts. */
export function bounceReason(e: SgEvent): string | null {
  if (e.event === 'bounce' && e.type !== 'blocked') return e.reason || 'bounce'
  if (e.event === 'dropped' && /bounced address/i.test(e.reason || '')) return e.reason || 'dropped'
  return null
}

/** A spam complaint, or a drop because SendGrid already lists the address as a spam reporter. */
export function isSpamReport(e: SgEvent): boolean {
  return e.event === 'spamreport' || (e.event === 'dropped' && /spam reporting address/i.test(e.reason || ''))
}
