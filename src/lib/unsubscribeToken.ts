import { createHmac, timingSafeEqual } from 'node:crypto'

export function generateUnsubscribeToken(email: string, secret: string): string {
  return createHmac('sha256', secret).update(email.toLowerCase()).digest('hex')
}

export function verifyUnsubscribeToken(
  email: string,
  token: string,
  secret: string
): boolean {
  if (!email || !token || !secret) return false
  try {
    const expected = generateUnsubscribeToken(email, secret)
    // constant-time comparison to prevent timing attacks
    const expectedBuf = Buffer.from(expected, 'hex')
    const tokenBuf = Buffer.from(token.length === expected.length ? token : expected, 'hex')
    return timingSafeEqual(expectedBuf, tokenBuf) && token.length === expected.length
  } catch {
    return false
  }
}
