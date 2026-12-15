/**
 * TCPA consent note: a short record first (what an agent needs at a glance),
 * then the exact text the person agreed to, kept as proof of consent.
 */
export function consentNoteBody(
  input: { consentText?: string; consentPolicyDate?: string; phone?: string },
  siteDomain: string,
  now: Date = new Date(),
): string {
  const when = now.toLocaleString('en-US', {
    timeZone: 'America/New_York',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
  const lines = [`Agreed to calls, texts and emails on the ${siteDomain} sign-up form, ${when} ET.`]
  if (input.phone) lines.push(`Phone given: ${input.phone}`)
  if (input.consentPolicyDate) lines.push(`Consent text dated: ${input.consentPolicyDate}`)
  lines.push('', 'Exact text they agreed to:', input.consentText || '')
  return lines.join('\n')
}
