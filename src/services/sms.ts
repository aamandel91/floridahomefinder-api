import config from '../config.js'

/**
 * Send one text through Twilio's REST API. Off (skipped, no error) until
 * TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_FROM_NUMBER are set on Render.
 */
export type SmsResult = { sent: true; sid: string } | { sent: false; reason: string }

/** "(954) 280-5673", "954.280.5673", "+1 954 280 5673" → "+19542805673"; null if not a US number. */
export function toE164(raw: string | null | undefined): string | null {
  const digits = String(raw || '').replace(/\D/g, '')
  if (digits.length === 10) return `+1${digits}`
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`
  return null
}

export async function sendSms(toRaw: string, body: string): Promise<SmsResult> {
  const { accountSid, authToken, fromNumber } = config.twilio
  if (!accountSid || !authToken || !fromNumber) return { sent: false, reason: 'twilio_not_configured' }
  const to = toE164(toRaw)
  if (!to) return { sent: false, reason: 'bad_phone' }

  const res = await fetch(
    `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(accountSid)}/Messages.json`,
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${accountSid}:${authToken}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ To: to, From: fromNumber, Body: body }),
      signal: AbortSignal.timeout(10_000),
    },
  )
  const data = (await res.json().catch(() => ({}))) as { sid?: string; message?: string; code?: number }
  if (!res.ok || !data.sid) {
    return { sent: false, reason: `twilio_${res.status}${data.code ? `_${data.code}` : ''}: ${data.message || ''}`.trim() }
  }
  return { sent: true, sid: data.sid }
}
