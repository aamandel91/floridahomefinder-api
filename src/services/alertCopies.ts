/**
 * Extra people who get a copy of a lead's saved-search alert, set by an agent
 * in the SureSend widget (Ruuster parity): up to 10 CC addresses and the
 * agent's own copy. Pure helpers so they can be tested without Mongo.
 */

export const MAX_CC_EMAILS = 10

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/

/** "a@x.com, b@y.com" or ['a@x.com'] → valid, lower-cased, de-duplicated, max 10. */
export function cleanCcEmails(value: unknown): string[] {
  const parts = Array.isArray(value)
    ? value.map(String)
    : typeof value === 'string'
      ? value.split(/[\s,;]+/)
      : []
  const out: string[] = []
  for (const raw of parts) {
    const email = raw.trim().toLowerCase()
    if (!email || !EMAIL_RE.test(email) || out.includes(email)) continue
    out.push(email)
    if (out.length >= MAX_CC_EMAILS) break
  }
  return out
}

/** True when the text holds an address that isn't valid (the form shows an error). */
export function hasInvalidCc(value: unknown): boolean {
  if (typeof value !== 'string') return false
  return value
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .some((s) => s && !EMAIL_RE.test(s))
}

export type CopyRole = 'household' | 'cc' | 'agent'

/**
 * CC and agent copies for one alert, minus the lead, anyone who clicked
 * "Stop these copies" on this search, and anyone already getting a copy.
 */
export function extraCopyRecipients(input: {
  leadEmail: string
  ccEmails?: string[] | null
  agentCopyEmail?: string | null
  stoppedEmails?: string[] | null
  alreadyCopied?: string[]
}): Array<{ email: string; role: CopyRole }> {
  const lead = input.leadEmail.trim().toLowerCase()
  const skip = new Set(
    [lead, ...(input.stoppedEmails || []), ...(input.alreadyCopied || [])].map((e) =>
      e.trim().toLowerCase(),
    ),
  )
  const out: Array<{ email: string; role: CopyRole }> = []
  const add = (email: string, role: CopyRole) => {
    const lower = email.trim().toLowerCase()
    if (!lower || skip.has(lower)) return
    skip.add(lower)
    out.push({ email: lower, role })
  }
  if (input.agentCopyEmail) add(input.agentCopyEmail, 'agent')
  for (const cc of (input.ccEmails || []).slice(0, MAX_CC_EMAILS)) add(cc, 'cc')
  return out
}

/**
 * The agent's household checkboxes ({ email: on }) applied to the search's
 * stopped list: unchecked adds the email, checked takes it off again.
 */
export function applyHouseholdChoices(stopped: string[] | null | undefined, choices: unknown): string[] {
  const out = new Set((stopped || []).map((e) => e.trim().toLowerCase()))
  if (!choices || typeof choices !== 'object' || Array.isArray(choices)) return [...out]
  for (const [raw, on] of Object.entries(choices as Record<string, unknown>)) {
    const email = raw.trim().toLowerCase()
    if (!EMAIL_RE.test(email) || typeof on !== 'boolean') continue
    if (on) out.delete(email)
    else out.add(email)
  }
  return [...out]
}
