import { tenant } from '../config/tenant.config.js'
import { TeamMemberModel } from '../models/TeamMember.js'
import { sendSms } from './sms.js'
import { fallbackAgentEmail } from './siteConfig.js'
import { listUsers, type SureSendLeadInput, type SureSendUser } from './suresend.js'

/**
 * Ruuster parity: text the lead's agent the moment a tour is requested, with
 * the day, time, the lead's phone and email, and the listing. The SureSend
 * lead, tag and call task still happen as before; this is on top.
 */

function field(input: SureSendLeadInput, key: string): string {
  const v = input.customFields?.[key]
  return typeof v === 'string' || typeof v === 'number' ? String(v).trim() : ''
}

/** "2026-12-19" → "Sat, Dec 19"; anything else is kept as sent. */
function readableDate(value: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!m) return value
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12))
  return date.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric' })
}

export function buildTourText(input: SureSendLeadInput, siteUrl: string): string {
  const name =
    input.name?.trim() ||
    [input.firstName, input.lastName].filter((s) => s?.trim()).join(' ').trim() ||
    'A lead'
  const when = [readableDate(field(input, 'preferred_tour_date')), field(input, 'preferred_tour_time')]
    .filter(Boolean)
    .join(' ')
  const home = input.propertyAddress?.trim() || (input.mlsNumber ? `MLS ${input.mlsNumber}` : 'a home')
  const mls = input.mlsNumber && input.propertyAddress ? ` (MLS ${input.mlsNumber})` : ''
  const link = input.mlsNumber ? `${siteUrl.replace(/\/$/, '')}/listing/${encodeURIComponent(input.mlsNumber)}` : ''
  return [
    `Tour request: ${name} wants to see ${home}${mls}${when ? ` on ${when}` : ''}.`,
    [input.phone?.trim(), input.email?.trim()].filter(Boolean).join(' · '),
    link,
  ]
    .filter(Boolean)
    .join('\n')
}

let usersCache: { at: number; users: SureSendUser[] } | null = null
export async function sureSendUsers(): Promise<SureSendUser[]> {
  if (usersCache && Date.now() - usersCache.at < 10 * 60_000) return usersCache.users
  const users = await listUsers()
  usersCache = { at: Date.now(), users }
  return users
}

/** The SureSend user with this email, if any (team access for open house setup). */
export async function sureSendUserByEmail(email: string | undefined): Promise<SureSendUser | null> {
  const wanted = (email || '').trim().toLowerCase()
  if (!wanted) return null
  const users = await sureSendUsers()
  return users.find((u) => u.email?.trim().toLowerCase() === wanted) || null
}

async function teamPhone(email: string | undefined): Promise<string | null> {
  if (!email) return null
  const member = await TeamMemberModel.findOne({ email: email.trim().toLowerCase(), active: true })
    .select({ phoneE164: 1 })
    .lean()
  return member?.phoneE164 || null
}

/**
 * The lead's SureSend agent's cell: their SureSend phone, else the FHF team
 * page phone for the same email. Falls back to the team's default agent.
 */
export async function agentPhoneFor(
  assignedUserId: string | undefined,
  opts: { fallback?: boolean } = {},
): Promise<string | null> {
  const users = await sureSendUsers().catch(() => [] as SureSendUser[])
  const agent = assignedUserId ? users.find((u) => u.id === assignedUserId) : undefined
  const fromAgent = agent?.phone || (await teamPhone(agent?.email))
  if (fromAgent) return fromAgent
  if (opts.fallback === false) return null
  const fallbackEmail = (await fallbackAgentEmail()).trim().toLowerCase()
  const fallback = users.find((u) => u.email?.trim().toLowerCase() === fallbackEmail)
  return fallback?.phone || (await teamPhone(fallbackEmail))
}

export async function textAgentAboutTour(
  input: SureSendLeadInput,
  assignedUserId: string | undefined,
): Promise<void> {
  const phone = await agentPhoneFor(assignedUserId)
  if (!phone) {
    console.warn('[TourText] no agent phone on file; text skipped')
    return
  }
  const result = await sendSms(phone, buildTourText(input, tenant.brand.siteUrl))
  if ('reason' in result) console.warn(`[TourText] not sent: ${result.reason}`)
}
