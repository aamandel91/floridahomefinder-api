import { splitNickname } from './personName.js'

/**
 * S-40: a name counts as "provided" only when a real one was sent.
 * A lone token equal to the email prefix (e.g. `jane` for jane@x.com) is a
 * fabricated name legacy clients used to send — treat it as no name, so an
 * update never overwrites a contact's real first/last name with it.
 */
export function resolveProvidedName(
  input: { name?: string; firstName?: string; lastName?: string },
  email: string,
): { firstName?: string; lastName?: string; nickname?: string } | undefined {
  const split = splitNickname(input.name || '')
  const parts = split.name.split(/\s+/).filter(Boolean)
  const firstName = (input.firstName || parts[0] || '').trim()
  const lastName = (input.lastName || parts.slice(1).join(' ')).trim()
  if (!firstName && !lastName) return undefined
  const emailPrefix = email.split('@')[0]?.trim().toLowerCase()
  if (!lastName && emailPrefix && firstName.toLowerCase() === emailPrefix) {
    return undefined
  }
  return {
    ...(firstName ? { firstName } : {}),
    ...(lastName ? { lastName } : {}),
    ...(split.nickname ? { nickname: split.nickname } : {}),
  }
}
