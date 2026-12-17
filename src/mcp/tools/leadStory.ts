import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import config from '../../config.js'
import { SiteUserModel } from '../../models/SiteUser.js'
import { LeadViewEventModel } from '../../models/LeadViewEvent.js'
import { fhfLeadProfileSource } from '../../services/leadProfile.js'
import { listLeadSearches } from '../../services/agentSearches.js'
import { alertEmailStats } from '../../services/alertEmailLog.js'
import { listAgentHomeValues } from '../../services/agentHomeValues.js'
import { matchesForLead } from '../../services/agentTools.js'
import { LEAD_EVENT_KINDS, newestLeadEvents, recentLeadEventsFor } from '../../services/leadEvents.js'
import { runWhoToCall, normalizeCriteria } from '../../services/whoToCall.js'
import {
  findPersonRoutingByEmail,
  listPonds,
  listUsers,
  personContactHistory,
  doNotContactPondIds,
} from '../../services/suresend.js'
import type { McpContext } from '../context.js'
import { serverSite, siteOf } from '../site.js'
import { jsonResult, clampLimit, escapeRegExp, assertLeads, type McpAuth } from './helpers.js'
import { scoreHotLeads, storyHeadline, topCounts, priceBand, type HotEvent } from '../leadScoring.js'
import { takeHeavySlot } from '../rateLimit.js'

const DAY_MS = 86_400_000
const emailSchema = z.string().email().describe("The lead's email")

/** SureSend facts for one email; never throws (the story still shows). */
export async function crmFacts(email: string) {
  if (!config.suresend.apiToken) return { connected: false as const }
  try {
    const person = await findPersonRoutingByEmail(email)
    if (!person) return { connected: true as const, inCrm: false as const }
    const [ponds, users, dnc, history] = await Promise.all([
      person.pondId ? listPonds().catch(() => []) : Promise.resolve([]),
      person.assignedUserId ? listUsers().catch(() => []) : Promise.resolve([]),
      doNotContactPondIds().catch(() => new Set<string>()),
      personContactHistory(person.id, [email]).catch(() => null),
    ])
    const agent = users.find((u) => u.id === person.assignedUserId)
    const touches = [history?.lastCall?.at, history?.lastText?.at, history?.lastEmail?.at].filter(Boolean) as string[]
    return {
      connected: true as const,
      inCrm: true as const,
      personId: person.id,
      stage: person.stage,
      pond: person.pondId ? ponds.find((p) => p.id === person.pondId)?.name ?? person.pondId : undefined,
      doNotContact: Boolean(person.pondId && dnc.has(person.pondId)),
      agent: agent ? `${agent.firstName} ${agent.lastName}`.trim() || agent.email : person.assignedUserId,
      phone: person.phone,
      lastCall: history?.lastCall?.at,
      lastText: history?.lastText?.at,
      lastAgentEmail: history?.lastEmail?.at,
      lastContactAt: touches.sort().pop(),
      ...(history ? {} : { historyError: 'Could not read calls/texts/emails from SureSend' }),
    }
  } catch (err) {
    return { connected: true as const, error: err instanceof Error ? err.message.slice(0, 200) : 'SureSend lookup failed' }
  }
}

export function registerLeadStoryTools(server: McpServer, _ctx: McpContext, auth: McpAuth): void {
  server.registerTool(
    'find_leads',
    {
      title: 'Find website leads (site users)',
      description:
        'Finds registered website users (buyers who signed up: views, favorites, saved searches) by name, email ' +
        'or phone, or the most recently active ones. Then call lead_story with an email for the whole picture.',
      inputSchema: {
        query: z.string().optional().describe('Part of a name, email or phone'),
        activeDays: z.number().int().min(1).max(365).optional().describe('Only users active on the site in this many days'),
        limit: z.number().int().min(1).max(100).optional(),
      },
    },
    async ({ query, activeDays, limit }) => {
      assertLeads(auth)
      const filter: Record<string, unknown> = {}
      if (query?.trim()) {
        const rx = new RegExp(escapeRegExp(query.trim()), 'i')
        const digits = query.replace(/\D/g, '')
        filter['$or'] = [
          { email: rx },
          { name: rx },
          ...(digits.length >= 4 ? [{ phone: new RegExp(digits.split('').join('\\D*')) }] : []),
        ]
      }
      if (activeDays) filter['lastActivityAt'] = { $gte: new Date(Date.now() - activeDays * DAY_MS) }
      const users = await SiteUserModel.find(filter)
        .select('email name phone createdAt lastActivityAt favorites emailOptOut site')
        .sort({ lastActivityAt: -1 })
        .limit(clampLimit(limit, 25, 100))
        .lean()
      return jsonResult({
        count: users.length,
        leads: users.map((u) => ({
          email: u.email,
          name: u.name,
          phone: u.phone,
          site: siteOf((u as { site?: unknown }).site),
          signedUpAt: u.createdAt,
          lastActivityAt: u.lastActivityAt,
          favorites: Array.isArray(u.favorites) ? u.favorites.length : 0,
          emailOptOut: Boolean(u.emailOptOut),
        })),
      })
    },
  )

  server.registerTool(
    'lead_story',
    {
      title: 'Lead story (one call)',
      description:
        "Everything about one website lead in one call: a short headline, what they viewed and saved, where and " +
        'at what price they look, their saved searches and alert emails (sent, opened, clicked), recent website ' +
        'events, homes matched to them, home value alerts, and SureSend stage, pond, agent and last call/text/email. ' +
        'Includes the site the lead belongs to.',
      inputSchema: { email: emailSchema },
    },
    async ({ email: rawEmail }) => {
      assertLeads(auth)
      const email = rawEmail.trim().toLowerCase()
      const now = new Date()
      const user = await SiteUserModel.findOne({ email }).lean()
      const [profile, searches, views, events, matches, homeValues, crm] = await Promise.all([
        fhfLeadProfileSource.load(email),
        listLeadSearches(email).catch(() => null),
        LeadViewEventModel.find({ email, viewedAt: { $gte: new Date(now.getTime() - 30 * DAY_MS) } })
          .select('mlsNumber zip label forRent viewedAt')
          .sort({ viewedAt: -1 })
          .limit(500)
          .lean(),
        recentLeadEventsFor(email, 25).catch(() => []),
        matchesForLead(email).catch(() => ({ homes: [] })),
        listAgentHomeValues(email).catch(() => []),
        crmFacts(email),
      ])
      if (!user && !profile && !searches?.lead.exists && !events.length) {
        return jsonResult({ email, found: false, message: 'No website user, events or saved searches for this email.', crm })
      }
      const stats = await alertEmailStats((searches?.searches ?? []).map((s) => s.id)).catch(() => new Map())
      const favorites = (Array.isArray(user?.favorites) ? user!.favorites : []) as Array<Record<string, unknown>>
      const favoritePrices = favorites.map((f) => Number(f['price'])).filter((n) => n > 0)
      const zips = topCounts(views.map((v) => v.zip))
      const activeSearches = (searches?.searches ?? []).filter((s) => s.status === 'active').length
      const site = searches?.lead.site ?? siteOf((user as { site?: unknown } | null)?.site)
      const headline = storyHeadline({
        name: user?.name,
        email,
        views30: views.length,
        favorites: favorites.length,
        activeSearches,
        lastActivityAt: user?.lastActivityAt,
        lastContactAt: 'lastContactAt' in crm ? crm.lastContactAt : undefined,
        stage: 'stage' in crm ? crm.stage : undefined,
        agent: 'agent' in crm ? crm.agent : undefined,
        topZips: zips,
        priceBand: priceBand(favoritePrices),
        now,
      })
      return jsonResult({
        email,
        found: true,
        site,
        headline,
        person: user
          ? {
              name: user.name,
              phone: user.phone,
              signedUpAt: user.createdAt,
              lastActivityAt: user.lastActivityAt,
              coBuyers: user.coBuyerIds?.length ?? 0,
              emailOptOut: Boolean(user.emailOptOut),
              smsAlerts: user.smsAlerts ? !user.smsAlerts.optedOutAt : false,
              autoSearch: searches?.lead ? { on: searches.lead.autoOn, held: searches.lead.held } : undefined,
            }
          : null,
        profile,
        views30Days: {
          count: views.length,
          distinctHomes: new Set(views.map((v) => v.mlsNumber)).size,
          topZips: zips,
          recent: views.slice(0, 15).map((v) => ({ mlsNumber: v.mlsNumber, label: v.label, zip: v.zip, forRent: v.forRent, at: v.viewedAt })),
        },
        favorites: favorites
          .slice(-15)
          .reverse()
          .map((f) => ({ mlsNumber: f['mlsNumber'], address: f['address'], price: f['price'], savedAt: f['savedAt'] })),
        savedSearches: (searches?.searches ?? []).map((s) => ({
          id: s.id,
          name: s.name,
          kind: s.kind,
          status: s.status,
          pausedReason: s.pausedReason,
          frequency: s.frequency,
          site: s.site,
          summary: s.summary,
          lastDigestAt: s.lastDigestAt,
          emails: stats.get(s.id) ?? { emailsSent: 0, opens: 0, clicks: 0 },
        })),
        homeValueAlerts: homeValues,
        matchedHomes30Days: matches.homes.slice(0, 15),
        recentEvents: events.map((e) => ({ kind: e.kind, at: e.occurredAt, site: e.site, property: e.data.property })),
        crm,
      })
    },
  )

  server.registerTool(
    'hot_leads',
    {
      title: 'Hot leads (recent high-intent activity)',
      description:
        'Leads with the most serious website activity lately (tour requests, agent contact, home value requests, ' +
        'new saved searches, repeat views, favorites, shares, email clicks), scored and ranked, with the homes ' +
        'involved. Default last 48 hours.',
      inputSchema: {
        hours: z.number().int().min(1).max(24 * 30).optional().describe('Look back this many hours (default 48)'),
        includeViews: z.boolean().optional().describe('Count plain listing views too (default false)'),
        limit: z.number().int().min(1).max(100).optional(),
      },
    },
    async ({ hours, includeViews, limit }) => {
      assertLeads(auth)
      const since = new Date(Date.now() - (hours ?? 48) * 3_600_000).toISOString()
      const kinds = LEAD_EVENT_KINDS.filter((k) => k !== 'lead.search' && (includeViews || k !== 'lead.property_view'))
      // Newest first, so a busy window drops the oldest events, never today's.
      const { events, truncated } = await newestLeadEvents({ since: new Date(since), kinds: [...kinds], max: 5000 })
      const all = events as HotEvent[]
      const leads = scoreHotLeads(all, serverSite())
      return jsonResult({
        since,
        eventsRead: all.length,
        ...(truncated ? { note: `Only the newest 5,000 events were read (back to ${all[all.length - 1]?.occurredAt}); narrow the hours.` } : {}),
        count: leads.length,
        leads: leads.slice(0, clampLimit(limit, 25, 100)),
      })
    },
  )

  server.registerTool(
    'leads_follow_up',
    {
      title: 'Leads to follow up (live, custom rules)',
      description:
        "Runs the who-to-call check now with your rules: website leads active in activeDays, engaged (viewed = any " +
        'view, favorite or saved search; meaningful = 3+ views, a favorite or a saved search) and not reached in ' +
        'SureSend for quietDays (contact: call only, call_or_text, or any incl. agent email). Do Not Contact pond ' +
        'leads are skipped. Returns counts by pond, stage and agent plus the leads. Not saved as the daily list. ' +
        'Checks up to maxLeads in SureSend (default 75, max 150; contact history is cached 2 hours).',
      inputSchema: {
        engagement: z.enum(['viewed', 'meaningful']).optional(),
        activeDays: z.number().int().min(1).max(90).optional(),
        quietDays: z.number().int().min(1).max(365).optional(),
        contact: z.enum(['call', 'call_or_text', 'any']).optional(),
        maxLeads: z.number().int().min(1).max(150).optional(),
        agent: z.string().optional().describe('Only leads of this agent (name as in byAgent)'),
        pond: z.string().optional().describe('Only leads in this pond (name as in byPond)'),
        stage: z.string().optional().describe('Only leads in this stage'),
        limit: z.number().int().min(1).max(200).optional().describe('Leads to return (default 50)'),
      },
    },
    async ({ agent, pond, stage, limit, ...rules }) => {
      assertLeads(auth)
      if (!config.suresend.apiToken) throw new Error('SureSend is not connected on this server (SURESEND_API_TOKEN).')
      takeHeavySlot(auth, 'leads_follow_up')
      const criteria = normalizeCriteria({ ...rules, maxLeads: rules.maxLeads ?? 75 })
      const run = await runWhoToCall(criteria, new Date(), { save: false })
      const match = (want: string | undefined, have: string | undefined) => !want || (have ?? '').toLowerCase() === want.toLowerCase()
      const leads = run.leads.filter((l) => match(agent, l.agent) && match(pond, l.pond) && match(stage, l.stage))
      return jsonResult({
        criteria: run.criteria,
        summary: run.summary,
        byPond: run.byPond,
        byStage: run.byStage,
        byAgent: run.byAgent,
        matching: leads.length,
        leads: leads.slice(0, clampLimit(limit, 50, 200)),
        site: serverSite(),
        note:
          run.summary.engaged > run.summary.checked
            ? `${run.summary.engaged - run.summary.checked} more engaged leads were not checked (maxLeads ${run.criteria.maxLeads}).`
            : undefined,
      })
    },
  )
}
