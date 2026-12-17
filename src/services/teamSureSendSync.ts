import { TeamMemberModel } from '../models/TeamMember.js'
import { listUsers, type SureSendUser } from './suresend.js'

/**
 * The /team roster follows the SureSend user list.
 *
 * - A SureSend user with no profile gets one (active, FloridaHomeFinder).
 * - Name and email follow SureSend. Phone is filled from SureSend only when
 *   the profile has none, so a number set on the admin Team page stays.
 *   Photo, bio, license, title, order and the active switch are left to the
 *   admin Team page.
 * - A synced profile whose user left SureSend is switched off.
 * - Profiles added by hand (no SureSend user) are never touched.
 */

export type TeamSyncChange = { action: 'create' | 'update' | 'deactivate'; name: string; email: string | null }
export type TeamSyncResult = { dryRun: boolean; users: number; changes: TeamSyncChange[] }

export function slugifyName(fullName: string): string {
  return fullName
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function fullNameOf(u: SureSendUser): string {
  return `${u.firstName} ${u.lastName}`.trim()
}

/** US numbers to +1XXXXXXXXXX; anything else is dropped. */
export function toE164(phone: string | undefined): string | null {
  const digits = (phone ?? '').replace(/\D/g, '')
  if (digits.length === 10) return `+1${digits}`
  if (digits.length === 11 && digits.startsWith('1')) return `+${digits}`
  return null
}

async function uniqueSlug(base: string): Promise<string> {
  const root = base || 'agent'
  let slug = root
  for (let n = 2; await TeamMemberModel.exists({ slug }); n++) slug = `${root}-${n}`
  return slug
}

export async function syncTeamFromSureSend(
  opts: { dryRun?: boolean } = {},
  fetchUsers: () => Promise<SureSendUser[]> = listUsers,
): Promise<TeamSyncResult> {
  const dryRun = opts.dryRun === true
  const users = (await fetchUsers()).filter((u) => u.email && fullNameOf(u))
  const changes: TeamSyncChange[] = []
  const seen = new Set<string>()

  for (const u of users) {
    seen.add(u.id)
    const email = u.email!.trim().toLowerCase()
    const fullName = fullNameOf(u)
    const phoneE164 = toE164(u.phone)
    const existing =
      (await TeamMemberModel.findOne({ suresendUserId: u.id })) ??
      (await TeamMemberModel.findOne({ email }))

    if (!existing) {
      changes.push({ action: 'create', name: fullName, email })
      if (!dryRun) {
        await TeamMemberModel.create({
          tenantScope: 'floridahomefinder',
          slug: await uniqueSlug(slugifyName(fullName)),
          fullName,
          title: 'Realtor',
          email,
          phoneE164,
          suresendUserId: u.id,
          active: true,
        })
      }
      continue
    }

    const patch: Record<string, unknown> = {}
    if (existing.suresendUserId !== u.id) patch.suresendUserId = u.id
    if (existing.fullName !== fullName) patch.fullName = fullName
    if (existing.email !== email) patch.email = email
    if (phoneE164 && !existing.phoneE164) patch.phoneE164 = phoneE164
    if (Object.keys(patch).length) {
      changes.push({ action: 'update', name: fullName, email })
      if (!dryRun) await TeamMemberModel.updateOne({ _id: existing._id }, { $set: patch })
    }
  }

  // An empty list is more likely a SureSend hiccup than everyone leaving.
  if (users.length > 0) {
    const gone = await TeamMemberModel.find({
      suresendUserId: { $nin: [...seen, null] },
      active: true,
    })
    for (const m of gone) {
      changes.push({ action: 'deactivate', name: m.fullName, email: m.email })
      if (!dryRun) await TeamMemberModel.updateOne({ _id: m._id }, { $set: { active: false } })
    }
  }

  return { dryRun, users: users.length, changes }
}
