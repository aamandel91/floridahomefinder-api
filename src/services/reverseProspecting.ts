/**
 * Reverse prospecting: each morning, find the leads that fit yesterday's new
 * listings and price drops, and give each lead's agent one SureSend task.
 *
 * Signals (FHF + Ruuster, per Andy 2026-12-12; Country Club browsing later):
 * - FHF saved searches: the buyer-count matcher (`savedSearchFitsHome`), plus
 *   the search's own minimum beds.
 * - FHF browsing: zips where the lead viewed 2+ for-sale homes in 60 days
 *   (same rule as the buyer count), narrowed to ± PRICE_TOLERANCE (of the home's price) of the median price of
 *   the homes they viewed, and at least the fewest beds they viewed.
 * - Ruuster saved searches (when RUUSTER_API_KEY is set): Ruuster's own
 *   prospects call, matched to SureSend by email. Optional and off by
 *   default: the job works from FHF data alone, since Andy plans to drop Ruuster.
 *
 * Leads get nothing from this job: it only tells agents. Every match is
 * stored in `reverse_prospect_hits` (dry run included), keyed on lead +
 * listing + price, so a home re-alerts a lead only when its price changes.
 * Writes to SureSend happen only when REVERSE_PROSPECTING_LIVE=1.
 */
import config from '../config.js'
import { repliersListings } from './instances.js'
import { RplStatus, RplType } from '../types/repliers.js'
import type { RplListingsSingle } from './repliers/listings.js'
import { SavedSearchModel, type ISavedSearch } from '../models/SavedSearch.js'
import { LeadViewEventModel } from '../models/LeadViewEvent.js'
import { SiteUserModel } from '../models/SiteUser.js'
import { TeamMemberModel } from '../models/TeamMember.js'
import { LeadTagStateModel } from '../models/LeadTagState.js'
import { TAG_FIXER_UPPER_INVESTOR } from './leadTags.js'
import { ReverseProspectHitModel } from '../models/ReverseProspectHit.js'
import { savedSearchFitsHome, PRICE_TOLERANCE, VIEW_LOOKBACK_DAYS, MIN_ZIP_VIEWS } from './areaBuyers.js'
import { countyIsSelected } from '../lib/countyName.js'
import { dayKeyET } from './repeatView.js'
import { listingUrl } from './leadActivity.js'
import {
  createNoteForPerson,
  createTaskForPerson,
  findPersonRoutingByEmail,
  listUsers,
} from './suresend.js'
import { ruusterEnabled, ruusterProspectsForMls } from './ruusterProspects.js'

export const COUNTIES = ['Broward', 'Palm Beach']
export const BROWSING_PRICE_BAND = PRICE_TOLERANCE
export const MAX_HOMES_PER_LEAD = 3
export const MAX_TASKS_PER_AGENT = 15
export const SKIP_STAGE_RE = /closed|trash|do not contact|\bdnc\b|archiv/i
const DAY_MS = 24 * 60 * 60 * 1000

export type Candidate = {
  mlsNumber: string
  listPrice: number
  trigger: 'new' | 'price_drop'
  address: string
  zip?: string
  city?: string
  lat?: number
  long?: number
  beds?: number
  /** MLS agent ids on the listing (listing's agents[].agentId). */
  agentIds?: string[]
  /** Team member who has the listing, when it is one of ours. */
  listedBy?: string
  /** Rooms Repliers rated Fair or Poor from photos, e.g. ['kitchen']. */
  fixerRooms?: string[]
}

export type Source = 'fhf_saved_search' | 'fhf_browsing' | 'ruuster_saved_search' | 'fhf_investor'

export type LeadMatch = {
  email: string
  name?: string
  /** Last FHF site activity; leads without one sort last. */
  lastActivityAt?: Date
  homes: Array<{ candidate: Candidate; reasons: string[]; sources: Source[]; inAlertEmail: boolean }>
}

function num(v: unknown): number | undefined {
  const n = typeof v === 'string' ? Number(v.replace(/[$,]/g, '')) : v
  return typeof n === 'number' && isFinite(n) && n > 0 ? n : undefined
}

export function money(n: number): string {
  return `$${Math.round(n).toLocaleString('en-US')}`
}

/** Pure: an active for-sale home in our counties, as the matcher sees it, or null. */
export function listingToHome(
  l: Partial<RplListingsSingle> & Record<string, unknown>,
): Omit<Candidate, 'trigger'> | null {
  const addr = (l.address || {}) as Record<string, unknown>
  if (!l.mlsNumber || l.status !== RplStatus.A) return null
  if (l.type && String(l.type).toLowerCase() !== RplType.Sale) return null
  if (!countyIsSelected(String(addr['area'] || ''), COUNTIES)) return null
  const listPrice = num(l.listPrice)
  if (!listPrice) return null
  const street = [addr['streetNumber'], addr['streetName'], addr['streetSuffix']]
    .filter(Boolean)
    .join(' ')
  const unit = addr['unitNumber'] ? ` #${addr['unitNumber']}` : ''
  const map = (l.map || {}) as Record<string, unknown>
  const details = (l.details || {}) as Record<string, unknown>
  const lat = Number(map['latitude'])
  const long = Number(map['longitude'])
  return {
    mlsNumber: l.mlsNumber,
    listPrice,
    address: `${street}${unit}${addr['city'] ? `, ${addr['city']}` : ''}`,
    zip: addr['zip'] ? String(addr['zip']).slice(0, 5) : undefined,
    city: addr['city'] ? String(addr['city']) : undefined,
    lat: isFinite(lat) && lat !== 0 ? lat : undefined,
    long: isFinite(long) && long !== 0 ? long : undefined,
    beds: num(details['numBedrooms']),
    agentIds: (Array.isArray(l.agents) ? l.agents : [])
      .map((a) => (a?.agentId ? String(a.agentId) : ''))
      .filter(Boolean),
    fixerRooms: fixerRoomsOf(l),
  }
}

const FIXER_RATINGS = ['below average', 'poor']

/** Pure: overall / kitchen / bathroom rated Fair or Poor by Repliers photo scores. */
export function fixerRoomsOf(l: Record<string, unknown>): string[] | undefined {
  const q = (l['imageInsights'] as { summary?: { quality?: { qualitative?: { overall?: string; features?: Record<string, string> } } } } | undefined)
    ?.summary?.quality?.qualitative
  if (!q) return undefined
  const rooms = [
    ['overall', q.overall],
    ['kitchen', q.features?.kitchen],
    ['bathroom', q.features?.bathroom],
  ]
    .filter(([, v]) => FIXER_RATINGS.includes(String(v)))
    .map(([room]) => String(room))
  return rooms.length ? rooms : undefined
}

/** Active team members by MLS agent id (TeamMember.repliersAgentIds). */
export async function teamAgentsById(): Promise<Map<string, { name: string; email?: string; suresendUserId?: string }>> {
  const members = await TeamMemberModel.find(
    { active: true, 'repliersAgentIds.0': { $exists: true } },
    { fullName: 1, email: 1, suresendUserId: 1, repliersAgentIds: 1 },
  ).lean()
  const out = new Map<string, { name: string; email?: string; suresendUserId?: string }>()
  for (const m of members) {
    for (const id of m.repliersAgentIds || []) {
      out.set(String(id), { name: m.fullName, email: m.email || undefined, suresendUserId: m.suresendUserId || undefined })
    }
  }
  return out
}

/** Pure: a new listing or price drop since `sinceMs`, in our counties. Exported for tests. */
export function toCandidate(
  l: Partial<RplListingsSingle> & Record<string, unknown>,
  sinceMs: number,
  nowMs: number,
): Candidate | null {
  const home = listingToHome(l)
  if (!home) return null

  // listDate is a calendar day stamped as midnight UTC: compare its date part
  // with the Eastern day of `since`, so "listed yesterday" counts.
  const listedDay = /^\d{4}-\d{2}-\d{2}/.test(String(l.listDate || '')) ? String(l.listDate).slice(0, 10) : ''
  const isNew = !!listedDay && listedDay >= dayKeyET(new Date(sinceMs))
  const cutMs = Date.parse(String(l.timestamps?.['lastPriceChanged'] || ''))
  const original = num(l['originalPrice'])
  const isDrop =
    !isNaN(cutMs) && cutMs >= sinceMs && cutMs <= nowMs && !!original && home.listPrice < original
  if (!isNew && !isDrop) return null
  return { ...home, trigger: isNew ? 'new' : 'price_drop' }
}

export type ViewerProfile = { zips: Set<string>; medianPrice?: number; minBeds?: number; zipCounts: Map<string, number> }

/**
 * Pure: per-lead browsing profile. Zips need MIN_ZIP_VIEWS distinct homes
 * (the buyer-count rule); price and beds come from every home they viewed.
 */
export function buildViewerProfile(
  views: Array<{ mlsNumber: string; zip?: string }>,
  listingFacts: Map<string, { price?: number; beds?: number }>,
): ViewerProfile {
  const homesByZip = new Map<string, Set<string>>()
  const mls = new Set<string>()
  for (const v of views) {
    mls.add(v.mlsNumber)
    if (!v.zip) continue
    let set = homesByZip.get(v.zip)
    if (!set) homesByZip.set(v.zip, (set = new Set()))
    set.add(v.mlsNumber)
  }
  const zipCounts = new Map<string, number>()
  for (const [zip, set] of homesByZip) if (set.size >= MIN_ZIP_VIEWS) zipCounts.set(zip, set.size)

  const prices = [...mls].map((m) => listingFacts.get(m)?.price).filter((p): p is number => !!p).sort((a, b) => a - b)
  const beds = [...mls].map((m) => listingFacts.get(m)?.beds).filter((b): b is number => !!b)
  const mid = prices.length
    ? prices.length % 2
      ? prices[(prices.length - 1) / 2]
      : (prices[prices.length / 2 - 1] + prices[prices.length / 2]) / 2
    : undefined
  return {
    zips: new Set(zipCounts.keys()),
    zipCounts,
    medianPrice: mid,
    minBeds: beds.length ? Math.min(...beds) : undefined,
  }
}

/** Pure: why this browsing profile fits the home, or null. Exported for tests. */
export function browsingReason(p: ViewerProfile, c: Candidate): string | null {
  if (!c.zip || !p.zips.has(c.zip) || !p.medianPrice) return null
  if (Math.abs(c.listPrice - p.medianPrice) > c.listPrice * BROWSING_PRICE_BAND) return null
  if (p.minBeds && c.beds && c.beds < p.minBeds) return null
  return `Viewed ${p.zipCounts.get(c.zip)} homes in ${c.zip}, typically around ${money(p.medianPrice)}`
}

/** Pure: the buyer-count matcher plus the search's minimum beds. Exported for tests. */
export function savedSearchReason(
  s: Pick<ISavedSearch, 'filters' | 'polygons' | 'name'>,
  c: Candidate,
): string | null {
  if (!savedSearchFitsHome(s, { zip: c.zip, city: c.city, lat: c.lat, long: c.long, price: c.listPrice })) return null
  const minBeds = num((s.filters || {})['minBeds'])
  if (minBeds && c.beds && c.beds < minBeds) return null
  return `Saved search "${s.name}"`
}

/**
 * Pure: keep each lead's best MAX_HOMES_PER_LEAD homes (most reasons, then
 * price drops) and order leads hottest first: FHF activity, newest first.
 */
export function rankLeads(leads: LeadMatch[]): LeadMatch[] {
  for (const lead of leads) {
    lead.homes.sort(
      (a, b) =>
        b.reasons.length - a.reasons.length ||
        Number(b.candidate.trigger === 'price_drop') - Number(a.candidate.trigger === 'price_drop'),
    )
    lead.homes = lead.homes.slice(0, MAX_HOMES_PER_LEAD)
  }
  return [...leads].sort(
    (a, b) => (b.lastActivityAt?.getTime() ?? 0) - (a.lastActivityAt?.getTime() ?? 0),
  )
}

/** Pure: SureSend task title and note body. Exported for tests. */
export function buildTaskText(lead: LeadMatch): { title: string; note: string } {
  const who = lead.name?.trim() || lead.email
  const n = lead.homes.length
  const title = `Reverse prospect: ${n} ${n === 1 ? 'home fits' : 'homes fit'} ${who}`
  const lines = lead.homes.map(({ candidate: c, reasons, inAlertEmail }) => {
    const what = c.trigger === 'new' ? 'New listing' : 'Price drop'
    const url = listingUrl(c.mlsNumber)
    return [
      `- ${c.address} (${what}, ${money(c.listPrice)})`,
      `  Why: ${reasons.join('; ')}`,
      inAlertEmail ? '  They already got this home in their FHF alert email, so call about it rather than resend it.' : '',
      c.listedBy ? `  Our team's listing (${c.listedBy}). Send it to them.` : '',
      url ? `  ${url}` : '',
    ]
      .filter(Boolean)
      .join('\n')
  })
  return { title, note: `${title}\n\n${lines.join('\n')}` }
}

async function fetchCandidates(since: Date, now: Date): Promise<Candidate[]> {
  const out = new Map<string, Candidate>()
  const fields = 'mlsNumber,status,type,class,listPrice,originalPrice,listDate,timestamps,address,map,details.numBedrooms,agents,imageInsights.summary.quality.qualitative'
  for (const boardId of config.settings.defaults.boardId) {
    for (let page = 1, pages = 1; page <= pages; page++) {
      const result = await repliersListings.search({
        boardId: [boardId],
        status: [RplStatus.A],
        type: [RplType.Sale],
        minUpdatedOn: dayKeyET(since),
        pageNum: page,
        resultsPerPage: 500,
        listings: true,
        fields,
      } as unknown as Parameters<typeof repliersListings.search>[0])
      pages = result.numPages || 1
      for (const l of (result.listings || []) as RplListingsSingle[]) {
        if (l.class === 'CommercialProperty') continue
        const c = toCandidate(l, since.getTime(), now.getTime())
        if (c) out.set(c.mlsNumber, c)
      }
    }
  }
  return [...out.values()]
}

async function fetchListingFacts(mlsNumbers: string[]): Promise<Map<string, { price?: number; beds?: number }>> {
  const facts = new Map<string, { price?: number; beds?: number }>()
  for (let i = 0; i < mlsNumbers.length; i += 100) {
    const chunk = mlsNumbers.slice(i, i + 100)
    const result = await repliersListings.search({
      boardId: config.settings.defaults.boardId,
      mlsNumber: chunk,
      status: [RplStatus.A, RplStatus.U],
      resultsPerPage: 100,
      listings: true,
      fields: 'mlsNumber,listPrice,details.numBedrooms',
    } as unknown as Parameters<typeof repliersListings.search>[0])
    for (const l of (result.listings || []) as RplListingsSingle[]) {
      facts.set(l.mlsNumber, { price: num(l.listPrice), beds: num(l.details?.['numBedrooms']) })
    }
  }
  return facts
}


export type FhfSignals = {
  searches: Array<Record<string, any>>
  userById: Map<string, { email: string; name?: string; lastActivityAt?: Date }>
  profiles: Map<string, ViewerProfile>
}

/** FHF saved searches and 60-day browsing profiles, loaded once per run. */
export async function loadFhfSignals(now: Date): Promise<FhfSignals> {
  const searches = await SavedSearchModel.find(
    { deliveryStatus: 'active' },
    { userId: 1, name: 1, filters: 1, polygons: 1, sentMlsNumbers: 1, lastDigestMlsNumbers: 1 },
  ).lean()
  const viewSince = new Date(now.getTime() - VIEW_LOOKBACK_DAYS * DAY_MS)
  const views = await LeadViewEventModel.find(
    { forRent: false, viewedAt: { $gte: viewSince } },
    { userId: 1, mlsNumber: 1, zip: 1 },
  ).lean()
  const userIds = [...new Set([...searches.map((s) => String(s.userId)), ...views.map((v) => String(v.userId))])]
  const users = await SiteUserModel.find({ _id: { $in: userIds } }, { email: 1, name: 1, lastActivityAt: 1 }).lean()
  const userById = new Map(users.map((u) => [String(u._id), u]))

  const viewsByUser = new Map<string, Array<{ mlsNumber: string; zip?: string }>>()
  for (const v of views) {
    const key = String(v.userId)
    if (!viewsByUser.has(key)) viewsByUser.set(key, [])
    viewsByUser.get(key)!.push({ mlsNumber: v.mlsNumber, zip: v.zip })
  }
  const facts = await fetchListingFacts([...new Set(views.map((v) => v.mlsNumber))])
  const profiles = new Map([...viewsByUser].map(([id, vs]) => [id, buildViewerProfile(vs, facts)]))
  return { searches, userById, profiles }
}

type AddMatch = (
  email: string,
  info: { name?: string; lastActivityAt?: Date },
  c: Candidate,
  reason: string,
  source: Source,
  inAlertEmail?: boolean,
) => void

/** Adds a (lead, home, reason) to `leads`, merging repeats. */
export function leadAdder(leads: Map<string, LeadMatch>): AddMatch {
  return (email, info, c, reason, source, inAlertEmail = false) => {
    const key = email.trim().toLowerCase()
    if (!key) return
    let lead = leads.get(key)
    if (!lead) leads.set(key, (lead = { email: key, ...info, homes: [] }))
    let home = lead.homes.find((h) => h.candidate.mlsNumber === c.mlsNumber)
    if (!home) lead.homes.push((home = { candidate: c, reasons: [], sources: [], inAlertEmail: false }))
    if (!home.reasons.includes(reason)) home.reasons.push(reason)
    if (!home.sources.includes(source)) home.sources.push(source)
    home.inAlertEmail ||= inAlertEmail
  }
}

/** Every FHF lead whose saved search or browsing fits this home. */
export function matchFhfSignals(c: Candidate, signals: FhfSignals, add: AddMatch): void {
  for (const s of signals.searches) {
    const reason = savedSearchReason(s as unknown as ISavedSearch, c)
    const u = signals.userById.get(String(s.userId))
    if (!reason || !u) continue
    const emailed = [...(s.sentMlsNumbers || []), ...(s.lastDigestMlsNumbers || [])].includes(c.mlsNumber)
    add(u.email, { name: u.name, lastActivityAt: u.lastActivityAt }, c, reason, 'fhf_saved_search', emailed)
  }
  for (const [id, profile] of signals.profiles) {
    const reason = browsingReason(profile, c)
    const u = signals.userById.get(id)
    if (reason && u) add(u.email, { name: u.name, lastActivityAt: u.lastActivityAt }, c, reason, 'fhf_browsing')
  }
}

export type InvestorLead = {
  email: string
  name?: string
  lastActivityAt?: Date
  /** ZIPs of homes they viewed (60 days) and cities in their saved searches, lowercased. */
  zips: Set<string>
  cities: Set<string>
}

/**
 * Leads with an active "Investor: Fixer-Upper Interest" tag, with the areas
 * they browse. Review-only matches: nothing here emails a lead.
 */
export async function loadInvestorLeads(now: Date, signals: FhfSignals): Promise<InvestorLead[]> {
  const tags = await LeadTagStateModel.find(
    { tag: TAG_FIXER_UPPER_INVESTOR, $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }] },
    { email: 1, userId: 1 },
  ).lean()
  if (!tags.length) return []
  const emails = tags.map((t) => t.email)
  const users = await SiteUserModel.find({ email: { $in: emails } }, { email: 1, name: 1, lastActivityAt: 1 }).lean()
  const byEmail = new Map(users.map((u) => [u.email.toLowerCase(), u]))
  return tags.map((t) => {
    const u = byEmail.get(t.email)
    const id = u ? String(u._id) : t.userId ? String(t.userId) : ''
    const zips = new Set(signals.profiles.get(id)?.zips ?? [])
    const cities = new Set<string>()
    for (const s of signals.searches) {
      if (String(s.userId) !== id) continue
      const c = (s.filters as Record<string, unknown> | undefined)?.['city']
      for (const name of Array.isArray(c) ? c : c ? [c] : []) cities.add(String(name).toLowerCase())
    }
    return { email: t.email, name: u?.name, lastActivityAt: u?.lastActivityAt, zips, cities }
  })
}

const ROOM_WORDS: Record<string, string> = { overall: 'overall', kitchen: 'kitchen', bathroom: 'bathroom' }

/** Pure: fixer-upper homes in an area an investor-tagged lead browses or saved. */
export function matchInvestorLeads(c: Candidate, investors: InvestorLead[], add: AddMatch): void {
  if (!c.fixerRooms?.length) return
  for (const lead of investors) {
    const inZip = !!c.zip && lead.zips.has(c.zip)
    const inCity = !!c.city && lead.cities.has(c.city.toLowerCase())
    if (!inZip && !inCity) continue
    const rooms = c.fixerRooms.map((r) => ROOM_WORDS[r] || r).join(', ')
    const where = inCity ? `saved a search in ${c.city}` : `browsed homes in ${c.zip}`
    add(
      lead.email,
      { name: lead.name, lastActivityAt: lead.lastActivityAt },
      c,
      `Fixer-upper (rated Fair/Poor: ${rooms}); investor-tagged lead ${where}`,
      'fhf_investor',
    )
  }
}

export type RunSummary = {
  runDay: string
  live: boolean
  candidates: number
  leadsMatched: number
  tasks: number
  notInSureSend: number
  skippedStage: number
  cappedByAgent: number
  alreadySent: number
  ruuster: 'on' | 'off'
  errors: string[]
}

export async function runReverseProspecting(now: Date = new Date()): Promise<RunSummary> {
  const since = new Date(now.getTime() - DAY_MS)
  const live = config.reverseProspecting.live
  const runDay = dayKeyET(now)
  const summary: RunSummary = {
    runDay, live, candidates: 0, leadsMatched: 0, tasks: 0, notInSureSend: 0,
    skippedStage: 0, cappedByAgent: 0, alreadySent: 0,
    ruuster: ruusterEnabled() ? 'on' : 'off', errors: [],
  }

  const candidates = await fetchCandidates(since, now)
  summary.candidates = candidates.length
  if (!candidates.length) return summary
  const team = await teamAgentsById()
  for (const c of candidates) {
    const id = c.agentIds?.find((a) => team.has(a))
    if (id) c.listedBy = team.get(id)!.name
  }

  const signals = await loadFhfSignals(now)
  const leads = new Map<string, LeadMatch>()
  const add = leadAdder(leads)
  for (const c of candidates) matchFhfSignals(c, signals, add)
  // Investor-tagged leads x fixer-upper homes (review + agent task only, never an email).
  try {
    const investors = await loadInvestorLeads(now, signals)
    if (investors.length) for (const c of candidates) matchInvestorLeads(c, investors, add)
  } catch (err) {
    summary.errors.push(`investor matches: ${err instanceof Error ? err.message : String(err)}`)
  }

  // ── Ruuster saved searches (throttled; ~10 listings a minute) ─────────
  if (ruusterEnabled()) {
    for (const c of candidates) {
      try {
        for (const p of await ruusterProspectsForMls(c.mlsNumber)) {
          add(p.email, { name: p.name }, c, `Ruuster saved search "${p.searchName}"`, 'ruuster_saved_search')
        }
      } catch (err) {
        summary.errors.push(`ruuster ${c.mlsNumber}: ${err instanceof Error ? err.message : String(err)}`)
        if (summary.errors.length > 20) break
      }
    }
  }

  // ── Drop homes this lead already heard about at this price ────────────
  const ranked = rankLeads(
    await Promise.all(
      [...leads.values()].map(async (lead) => {
        const prior = await ReverseProspectHitModel.find(
          { email: lead.email, mlsNumber: { $in: lead.homes.map((h) => h.candidate.mlsNumber) } },
          { mlsNumber: 1, listPrice: 1 },
        ).lean()
        const seen = new Set(prior.map((p) => `${p.mlsNumber}:${p.listPrice}`))
        const before = lead.homes.length
        lead.homes = lead.homes.filter((h) => !seen.has(`${h.candidate.mlsNumber}:${h.candidate.listPrice}`))
        summary.alreadySent += before - lead.homes.length
        return lead
      }),
    ).then((all) => all.filter((l) => l.homes.length)),
  )
  summary.leadsMatched = ranked.length

  // ── SureSend: who owns each lead, then (live only) task + note ────────
  const perAgent = new Map<string, number>()
  for (const lead of ranked) {
    let person: Awaited<ReturnType<typeof findPersonRoutingByEmail>>
    try {
      person = await findPersonRoutingByEmail(lead.email)
    } catch (err) {
      summary.errors.push(`suresend lookup: ${err instanceof Error ? err.message : String(err)}`)
      continue
    }
    if (!person) { summary.notInSureSend++; continue }
    if (person.stage && SKIP_STAGE_RE.test(person.stage)) { summary.skippedStage++; continue }
    const agent = person.assignedUserId || 'unassigned'
    const count = perAgent.get(agent) || 0
    if (count >= MAX_TASKS_PER_AGENT) { summary.cappedByAgent++; continue }
    perAgent.set(agent, count + 1)

    let delivered = false
    if (live) {
      const { title, note } = buildTaskText(lead)
      try {
        await createNoteForPerson(person.id, title, note)
        await createTaskForPerson(person.id, title, 'call', now.toISOString())
        delivered = true
      } catch (err) {
        summary.errors.push(`suresend write: ${err instanceof Error ? err.message : String(err)}`)
        continue // not stored, so tomorrow's run retries it
      }
    }
    summary.tasks++
    for (const h of lead.homes) {
      await ReverseProspectHitModel.updateOne(
        { email: lead.email, mlsNumber: h.candidate.mlsNumber, listPrice: h.candidate.listPrice },
        {
          $setOnInsert: {
            trigger: h.candidate.trigger,
            reasons: h.reasons,
            sources: h.sources,
            address: h.candidate.address,
            runDay,
            personId: person.id,
            assignedUserId: person.assignedUserId,
            delivered,
          },
        },
        { upsert: true },
      )
    }
  }
  return summary
}

/** The latest run's matches, grouped by agent then lead, for Andy's dry-run review. */
export async function latestReverseProspectReport() {
  const last = await ReverseProspectHitModel.findOne({}, { runDay: 1 }).sort({ runDay: -1 }).lean()
  if (!last) return { runDay: null, agents: [] }
  const hits = await ReverseProspectHitModel.find({ runDay: last.runDay }).lean()
  let names = new Map<string, string>()
  try {
    names = new Map((await listUsers()).map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]))
  } catch {
    // Names are a nicety; ids still identify the agent.
  }
  const agents = new Map<string, Map<string, typeof hits>>()
  for (const h of hits) {
    const agent = h.assignedUserId ? names.get(h.assignedUserId) || h.assignedUserId : 'Unassigned'
    if (!agents.has(agent)) agents.set(agent, new Map())
    const leads = agents.get(agent)!
    if (!leads.has(h.email)) leads.set(h.email, [])
    leads.get(h.email)!.push(h)
  }
  return {
    runDay: last.runDay,
    agents: [...agents].map(([agent, leads]) => ({
      agent,
      leads: [...leads].map(([email, hs]) => ({
        email,
        homes: hs.map((h) => ({
          mlsNumber: h.mlsNumber, address: h.address, listPrice: h.listPrice,
          trigger: h.trigger, reasons: h.reasons, delivered: h.delivered,
        })),
      })),
    })),
  }
}
