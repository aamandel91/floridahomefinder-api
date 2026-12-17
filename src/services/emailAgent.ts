/**
 * Who a buyer email comes from (Andy 2026-12-14): the buyer's assigned agent
 * in SureSend, with headshot, title and license from the FHF admin Team page
 * (matched by email). No agent, or any lookup error: the team leader.
 */
import { tenant as backendTenant } from '../config/tenant.config.js'
import { TeamMemberModel } from '../models/TeamMember.js'
import { findAssignedAgentByEmail } from './suresend.js'
import { fallbackAgentEmail } from './siteConfig.js'

export type EmailAgent = {
  name: string
  email?: string
  phone?: string
  headshotUrl?: string
  title?: string
  license?: string
}

/** "+19542805673" or "9542805673" -> "(954) 280-5673"; anything else as given. */
export function formatPhone(raw?: string | null): string | undefined {
  if (!raw) return undefined
  const d = raw.replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '')
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : raw
}

async function teamMember(email: string) {
  return TeamMemberModel.findOne({
    email: email.toLowerCase(),
    active: true,
    tenantScope: { $in: ['floridahomefinder', 'both'] },
  }).lean()
}

async function profile(base: { name?: string; email: string; phone?: string }): Promise<EmailAgent> {
  const m = await teamMember(base.email).catch(() => null)
  return {
    name: m?.fullName || base.name || backendTenant.brand.leaderName,
    email: base.email,
    phone: formatPhone(m?.phoneE164 || base.phone),
    headshotUrl: m?.headshotUrl || undefined,
    title: m?.title || undefined,
    license: m?.licenseNumber || undefined,
  }
}

export async function leaderAgent(): Promise<EmailAgent> {
  return profile({ name: backendTenant.brand.leaderName, email: await fallbackAgentEmail() })
}

export async function agentForRecipient(email: string): Promise<EmailAgent> {
  try {
    const assigned = await findAssignedAgentByEmail(email)
    if (assigned) return await profile(assigned)
  } catch {
    // Fall through to the team leader; never block an email on this.
  }
  return leaderAgent()
}
