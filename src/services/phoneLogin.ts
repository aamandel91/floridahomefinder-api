/**
 * Sierra-style sign-in (Andy 2026-12-14): the phone number on the account
 * works as the password. Compares the last 10 digits, so "(954) 555-0123",
 * "9545550123" and "+1 954 555 0123" all match.
 */
export function phoneMatchesPassword(phone: string | undefined, typed: string): boolean {
  const digits = (v: string) => v.replace(/\D/g, '')
  const stored = digits(phone || '').slice(-10)
  const entered = digits(typed)
  return stored.length === 10 && entered.length >= 10 && entered.slice(-10) === stored
}
