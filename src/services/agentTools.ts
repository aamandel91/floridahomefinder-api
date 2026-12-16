/**
 * Reverse prospecting for agents, inside SureSend (Andy 2026-12-15: "a tool
 * inside SureSend", registered once by the team admin and shared with agents).
 *
 * - Homes for my leads: the daily reverse-prospecting matches for the leads
 *   assigned to the agent who opened the tool, with links to copy into a text.
 * - My listings: the agent's active listings (TeamMember.repliersAgentIds),
 *   each with the buyers in our database who fit it, and who owns each buyer.
 * - Alert the owner: when a buyer belongs to another agent (not the listing
 *   agent's own lead, not in a pond), the listing agent can nudge that agent
 *   to send the home to their client: a SureSend note + task on the buyer and
 *   an email to the owning agent. Writes only when REVERSE_PROSPECTING_LIVE=1.
 */
import config from '../config.js'
import { repliersListings, sendgridService } from './instances.js'
import { RplStatus, RplType } from '../types/repliers.js'
import type { RplListingsSingle } from './repliers/listings.js'
import { TeamMemberModel } from '../models/TeamMember.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { ReverseProspectHitModel } from '../models/ReverseProspectHit.js'
import { CoopListingAlertModel } from '../models/CoopListingAlert.js'
import { listingUrl } from './leadActivity.js'
import {
  createNoteForPerson,
  createTaskForPerson,
  doNotContactPondIds,
  findPersonRoutingByEmail,
  listUsers,
  type SureSendUser,
} from './suresend.js'
import {
  SKIP_STAGE_RE,
  leadAdder,
  listingToHome,
  loadFhfSignals,
  matchFhfSignals,
  money,
  type Candidate,
  type FhfSignals,
  type LeadMatch,
} from './reverseProspecting.js'

export const MAX_BUYERS_PER_LISTING = 25
export const MAX_AGENT_LISTINGS = 40
const MATCH_DAYS = 14
const CACHE_MS = 10 * 60_000
const DAY_MS = 24 * 60 * 60 * 1000

export type OwnerKind = 'mine' | 'pond' | 'agent' | 'unassigned' | 'not_in_crm'

export type BuyerOwner = { kind: OwnerKind; agentId?: string; agentName?: string; personId?: string }

export type ToolUser = { id?: string; email?: string }

// ── small caches: one tool page load can touch hundreds of buyers ─────────
let signalsCache: { at: number; value: Promise<FhfSignals> } | null = null
let usersCache: { at: number; value: Promise<SureSendUser[]> } | null = null
let dncCache: { at: number; value: Promise<Set<string>> } | null = null
const routingCache = new Map<string, { at: number; value: Promise<Awaited<ReturnType<typeof findPersonRoutingByEmail>>> }>()

function cached<T>(slot: { at: number; value: Promise<T> } | null, load: () => Promise<T>): { at: number; value: Promise<T> } {
  if (slot && Date.now() - slot.at < CACHE_MS) return slot
  const value = load()
  value.catch(() => undefined)
  return { at: Date.now(), value }
}

function signals(): Promise<FhfSignals> {
  signalsCache = cached(signalsCache, () => loadFhfSignals(new Date()))
  return signalsCache.value
}

function users(): Promise<SureSendUser[]> {
  usersCache = cached(usersCache, () => listUsers())
  return usersCache.value
}

function dncPonds(): Promise<Set<string>> {
  dncCache = cached(dncCache, () => doNotContactPondIds().catch(() => new Set<string>()))
  return dncCache.value
}

function routing(email: string) {
  const key = email.toLowerCase()
  const slot = cached(routingCache.get(key) || null, () => findPersonRoutingByEmail(key))
  routingCache.set(key, slot)
  return slot.value
}

function userName(u?: SureSendUser): string | undefined {
  return u ? `${u.firstName} ${u.lastName}`.trim() || u.email : undefined
}

/** Pure: who owns this buyer, from the viewer's point of view. Exported for tests. */
export function classifyOwner(
  person: { id: string; assignedUserId?: string; pondId?: string } | null,
  viewerUserId: string | undefined,
  agentName: (id: string) => string | undefined,
): BuyerOwner {
  if (!person) return { kind: 'not_in_crm' }
  const base = { personId: person.id }
  if (person.pondId) return { ...base, kind: 'pond' }
  if (!person.assignedUserId) return { ...base, kind: 'unassigned' }
  if (viewerUserId && person.assignedUserId === viewerUserId) return { ...base, kind: 'mine', agentId: person.assignedUserId }
  return { ...base, kind: 'agent', agentId: person.assignedUserId, agentName: agentName(person.assignedUserId) }
}

/** The team member behind a SureSend user: by SureSend user id, then by email. */
export async function teamMemberForUser(user: ToolUser) {
  const or: Array<Record<string, string>> = []
  if (user.id) or.push({ suresendUserId: String(user.id) })
  if (user.email) or.push({ email: user.email.toLowerCase() })
  if (!or.length) return null
  return TeamMemberModel.findOne({ active: true, $or: or }).lean()
}

/** Active for-sale listings for these MLS agent ids (Repliers `agent=` filter). */
async function listingsForAgents(agentIds: string[]): Promise<Array<Omit<Candidate, 'trigger'>>> {
  const out = new Map<string, Omit<Candidate, 'trigger'>>()
  const fields = 'mlsNumber,status,type,class,listPrice,address,map,details.numBedrooms,agents'
  for (const agent of agentIds) {
    const result = await repliersListings.search({
      boardId: config.settings.defaults.boardId,
      agent,
      status: [RplStatus.A],
      type: [RplType.Sale],
      resultsPerPage: MAX_AGENT_LISTINGS,
      listings: true,
      fields,
    } as unknown as Parameters<typeof repliersListings.search>[0])
    for (const l of (result.listings || []) as RplListingsSingle[]) {
      // Repliers matches `agent` loosely; keep only listings that carry this id.
      if (!(l.agents || []).some((a) => String(a?.agentId) === agent)) continue
      const home = listingToHome(l)
      if (home) out.set(home.mlsNumber, home)
    }
  }
  return [...out.values()].slice(0, MAX_AGENT_LISTINGS)
}

/** Pure: buyers for one home, best first, capped. Exported for tests. */
export function rankBuyers(leads: LeadMatch[], mlsNumber: string) {
  return leads
    .map((lead) => {
      const home = lead.homes.find((h) => h.candidate.mlsNumber === mlsNumber)
      return home ? { email: lead.email, name: lead.name, lastActivityAt: lead.lastActivityAt, reasons: home.reasons } : null
    })
    .filter((b): b is NonNullable<typeof b> => !!b)
    .sort(
      (a, b) =>
        b.reasons.length - a.reasons.length ||
        (b.lastActivityAt?.getTime() ?? 0) - (a.lastActivityAt?.getTime() ?? 0),
    )
    .slice(0, MAX_BUYERS_PER_LISTING)
}

/** My listings, each with the buyers who fit it and who owns each buyer. */
export async function myListingBuyers(user: ToolUser) {
  const member = await teamMemberForUser(user)
  const agentIds = (member?.repliersAgentIds || []).map(String).filter(Boolean)
  if (!member || !agentIds.length) {
    return { linked: false as const, agentName: member?.fullName, listings: [] }
  }
  const homes = await listingsForAgents(agentIds)
  const sig = await signals()
  const [allUsers, dnc] = await Promise.all([users().catch(() => [] as SureSendUser[]), dncPonds()])
  const nameOf = (id: string) => userName(allUsers.find((u) => u.id === id))
  const viewerId = user.id ? String(user.id) : member.suresendUserId || undefined
  const alerted = await CoopListingAlertModel.find(
    { mlsNumber: { $in: homes.map((h) => h.mlsNumber) } },
    { email: 1, mlsNumber: 1, listPrice: 1, createdAt: 1 },
  ).lean()

  const listings = []
  for (const home of homes) {
    const leads = new Map<string, LeadMatch>()
    matchFhfSignals({ ...home, trigger: 'new' }, sig, leadAdder(leads))
    const buyers = []
    for (const b of rankBuyers([...leads.values()], home.mlsNumber)) {
      let person: Awaited<ReturnType<typeof findPersonRoutingByEmail>> = null
      try {
        person = await routing(b.email)
      } catch {
        // Show the buyer anyway; ownership just reads "not in SureSend".
      }
      if (person?.stage && SKIP_STAGE_RE.test(person.stage)) continue
      if (person?.pondId && dnc.has(person.pondId)) continue
      const sent = alerted.find((a) => a.email === b.email && a.mlsNumber === home.mlsNumber && a.listPrice === home.listPrice)
      buyers.push({
        email: b.email,
        name: b.name,
        reasons: b.reasons,
        lastActivityAt: b.lastActivityAt,
        owner: classifyOwner(person, viewerId, nameOf),
        ownerAlertedAt: sent?.createdAt,
      })
    }
    listings.push({ ...home, url: listingUrl(home.mlsNumber), buyers })
  }
  return { linked: true as const, agentName: member.fullName, listings }
}

/** Recent daily matches for the leads assigned to this SureSend user. */
export async function matchesForAgent(user: ToolUser) {
  if (!user.id) return { leads: [] }
  const since = new Date(Date.now() - MATCH_DAYS * DAY_MS)
  const hits = await ReverseProspectHitModel.find({ assignedUserId: String(user.id), createdAt: { $gte: since } })
    .sort({ createdAt: -1 })
    .limit(300)
    .lean()
  return { leads: await groupHits(hits) }
}

/** Recent daily matches for one lead (contact tab in SureSend). */
export async function matchesForLead(email: string) {
  const since = new Date(Date.now() - 30 * DAY_MS)
  const hits = await ReverseProspectHitModel.find({ email: email.toLowerCase(), createdAt: { $gte: since } })
    .sort({ createdAt: -1 })
    .limit(50)
    .lean()
  return { homes: (await groupHits(hits))[0]?.homes || [] }
}

async function groupHits(hits: Array<Record<string, any>>) {
  const names = new Map(
    (await SiteUserModel.find({ email: { $in: [...new Set(hits.map((h) => h.email))] } }, { email: 1, name: 1 }).lean()).map(
      (u) => [u.email, u.name],
    ),
  )
  const byLead = new Map<string, { email: string; name?: string; personId?: string; homes: any[] }>()
  for (const h of hits) {
    let lead = byLead.get(h.email)
    if (!lead) byLead.set(h.email, (lead = { email: h.email, name: names.get(h.email), personId: h.personId, homes: [] }))
    lead.homes.push({
      mlsNumber: h.mlsNumber,
      address: h.address,
      listPrice: h.listPrice,
      trigger: h.trigger,
      reasons: h.reasons,
      runDay: h.runDay,
      url: listingUrl(h.mlsNumber),
    })
  }
  return [...byLead.values()]
}

/** Pure: the note, task and email for a co-op nudge. Exported for tests. */
export function buildOwnerAlert(input: {
  listingAgent: string
  ownerName?: string
  buyerName?: string
  buyerEmail: string
  home: { address: string; listPrice: number; mlsNumber: string }
  reasons: string[]
  url?: string
}) {
  const buyer = input.buyerName?.trim() || input.buyerEmail
  const subject = `Team listing fits your client ${buyer}`
  const lines = [
    `${input.listingAgent} has a listing that looks like a fit for ${buyer}:`,
    `${input.home.address} (${money(input.home.listPrice)}, MLS ${input.home.mlsNumber})`,
    input.reasons.length ? `Why: ${input.reasons.join('; ')}` : '',
    input.url || '',
    `Send it to ${buyer} and loop in ${input.listingAgent} for showings.`,
  ].filter(Boolean)
  return {
    subject,
    note: lines.join('\n'),
    task: `Send ${input.home.address} to ${buyer} (team listing, ${input.listingAgent})`,
  }
}

export type AlertResult =
  | { ok: true; dryRun: boolean; ownerName?: string; message: string }
  | { ok: false; status: number; error: string }

/** The listing agent nudges another agent: "our listing fits your client". */
export async function alertLeadOwner(user: ToolUser, mlsNumber: string, buyerEmail: string): Promise<AlertResult> {
  const result = await myListingBuyers(user)
  const listing = result.listings.find((l) => l.mlsNumber === mlsNumber)
  if (!listing) return { ok: false, status: 404, error: 'That listing is not one of your active listings.' }
  const buyer = listing.buyers.find((b) => b.email === buyerEmail.toLowerCase())
  if (!buyer) return { ok: false, status: 404, error: 'That buyer no longer matches this listing.' }
  if (buyer.owner.kind !== 'agent' || !buyer.owner.agentId || !buyer.owner.personId) {
    return { ok: false, status: 400, error: 'Only buyers owned by another agent can be alerted.' }
  }
  if (buyer.ownerAlertedAt) return { ok: false, status: 409, error: 'Their agent was already alerted about this home.' }

  const owner = (await users().catch(() => [] as SureSendUser[])).find((u) => u.id === buyer.owner.agentId)
  const text = buildOwnerAlert({
    listingAgent: result.agentName || 'A teammate',
    ownerName: buyer.owner.agentName,
    buyerName: buyer.name,
    buyerEmail: buyer.email,
    home: listing,
    reasons: buyer.reasons,
    url: listing.url,
  })
  if (!config.reverseProspecting.live) {
    return { ok: true, dryRun: true, ownerName: buyer.owner.agentName, message: 'Test mode: nothing was sent.' }
  }

  await createNoteForPerson(buyer.owner.personId, text.subject, text.note)
  await createTaskForPerson(buyer.owner.personId, text.task, 'todo', new Date().toISOString())
  if (owner?.email) {
    const html = text.note
      .split('\n')
      .map((line) => (line.startsWith('http') ? `<p><a href="${line}">${line}</a></p>` : `<p>${escapeHtml(line)}</p>`))
      .join('')
    await sendgridService
      .send({
        to: { email: owner.email, name: buyer.owner.agentName },
        fromName: result.agentName || 'FloridaHomeFinder',
        subject: text.subject,
        html,
        text: text.note,
        signInLinks: false,
        ...(user.email ? { replyTo: user.email } : {}),
      })
      .catch(() => undefined) // The SureSend task already carries the nudge.
  }
  await CoopListingAlertModel.updateOne(
    { email: buyer.email, mlsNumber, listPrice: listing.listPrice },
    { $setOnInsert: { ownerUserId: buyer.owner.agentId, listingAgentUserId: user.id, personId: buyer.owner.personId } },
    { upsert: true },
  )
  return { ok: true, dryRun: false, ownerName: buyer.owner.agentName, message: 'Alert sent.' }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
}
