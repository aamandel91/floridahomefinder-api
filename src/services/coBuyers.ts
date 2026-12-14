import crypto from 'node:crypto'

import type { LeadActivity } from './leadActivity.js'

/**
 * "Shop together": a site user invites a spouse or co-buyer by link. Once
 * linked, each sees the other's saved homes and notes. Pure helpers here so
 * they can be tested without Mongo.
 */

export const MAX_CO_BUYERS = 3
export const MAX_NOTE_LENGTH = 500

export function newInviteToken(): string {
  return crypto.randomBytes(18).toString('base64url')
}

export function isInviteToken(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Za-z0-9_-]{20,40}$/.test(value)
}

/** Trimmed note, '' to clear, or null when the input is not a string. */
export function sanitizeNote(value: unknown): string | null {
  if (typeof value !== 'string') return null
  return value.replace(/[\u0000-\u0008\u000b-\u001f]/g, '').trim().slice(0, MAX_NOTE_LENGTH)
}

/** First name for "Alex invited you"; never the email address. */
export function displayFirstName(name?: string | null): string {
  const first = (name ?? '').trim().split(/\s+/)[0]
  return first || 'Your co-buyer'
}

/** CRM signal for both people: two buyers from one household are shopping together. */
export function buildCoBuyerLinkedActivity(input: {
  email: string
  partnerName?: string | null
  partnerEmail: string
}): LeadActivity {
  const who = input.partnerName?.trim() || input.partnerEmail
  return {
    email: input.email,
    ruusterEvent: 'lead.co_buyer_linked',
    tags: ['Co-Buyer Linked'],
    note: {
      subject: 'Shopping with a co-buyer',
      body: `Linked favorites with ${who} (${input.partnerEmail}) on the website. They can see each other's saved homes and notes.`,
    },
    metadata: { source: 'website_co_buyer' },
  }
}

/**
 * Who gets a copy of a lead's saved-search alert: linked co-buyers with an
 * email, minus the lead and anyone who stopped copies of this search.
 */
export function alertCopyRecipients(input: {
  leadEmail: string
  coBuyers: Array<{ email?: string | null; name?: string | null }>
  stoppedEmails?: string[] | null
}): Array<{ email: string; name?: string }> {
  const lead = input.leadEmail.trim().toLowerCase()
  const stopped = new Set((input.stoppedEmails || []).map((e) => e.trim().toLowerCase()))
  const seen = new Set<string>()
  const out: Array<{ email: string; name?: string }> = []
  for (const c of input.coBuyers) {
    const email = (c.email || '').trim().toLowerCase()
    if (!email || email === lead || stopped.has(email) || seen.has(email)) continue
    seen.add(email)
    out.push({ email, ...(c.name?.trim() ? { name: c.name.trim() } : {}) })
  }
  return out.slice(0, MAX_CO_BUYERS)
}
