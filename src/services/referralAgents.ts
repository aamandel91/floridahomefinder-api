import { TeamMemberModel } from '../models/TeamMember.js'
import { listUsers } from './suresend.js'

/**
 * Agent referral links: site URL + ?ref=<team-member-slug>. A lead who
 * registers after arriving through one is assigned to that agent in
 * SureSend (when the lead is new or has no agent yet). The agent is matched
 * to a SureSend user by the email on their team profile.
 */

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,79}$/

let usersCache: { byEmail: Map<string, string>; at: number } | null = null
const USERS_CACHE_MS = 10 * 60_000

async function crmUserIdsByEmail(): Promise<Map<string, string>> {
  if (usersCache && Date.now() - usersCache.at < USERS_CACHE_MS) return usersCache.byEmail
  const users = await listUsers()
  const byEmail = new Map<string, string>()
  for (const u of users) {
    const email = u.email?.trim().toLowerCase()
    if (email) byEmail.set(email, u.id)
  }
  usersCache = { byEmail, at: Date.now() }
  return byEmail
}

export type ReferralAgent = { slug: string; name: string; crmUserId: string }

/** The agent behind a ?ref= slug, or null when unknown, inactive or not in SureSend. */
export async function resolveReferralAgent(slugRaw: string): Promise<ReferralAgent | null> {
  const slug = slugRaw.trim().toLowerCase()
  if (!SLUG_RE.test(slug)) return null
  const member = await TeamMemberModel.findOne({
    slug,
    active: true,
    tenantScope: { $in: ['floridahomefinder', 'both'] },
  })
    .select({ slug: 1, fullName: 1, email: 1 })
    .lean()
  const email = member?.email?.trim().toLowerCase()
  if (!member || !email) return null
  const crmUserId = (await crmUserIdsByEmail()).get(email)
  return crmUserId ? { slug: member.slug, name: member.fullName, crmUserId } : null
}

export type ReferralAgentRow = {
  slug: string
  name: string
  email: string | null
  /** False when no SureSend user has this email: leads won't be assigned. */
  crmMatched: boolean
}

/** Every active FHF team member, for the admin referral-links page. */
export async function listReferralAgents(): Promise<ReferralAgentRow[]> {
  const members = await TeamMemberModel.find({
    active: true,
    tenantScope: { $in: ['floridahomefinder', 'both'] },
  })
    .sort({ sortOrder: 1, fullName: 1 })
    .select({ slug: 1, fullName: 1, email: 1 })
    .lean()
  let byEmail = new Map<string, string>()
  try {
    byEmail = await crmUserIdsByEmail()
  } catch {
    // SureSend down: show every agent as unmatched rather than failing the page.
  }
  return members.map((m) => {
    const email = m.email?.trim().toLowerCase() || null
    return {
      slug: m.slug,
      name: m.fullName,
      email,
      crmMatched: Boolean(email && byEmail.has(email)),
    }
  })
}
