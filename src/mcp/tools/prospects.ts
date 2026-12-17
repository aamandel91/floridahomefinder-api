import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { buyersForHome, cachedFhfSignals } from '../../services/agentTools.js'
import { findPersonRoutingByEmail, doNotContactPondIds } from '../../services/suresend.js'
import { SKIP_STAGE_RE } from '../../services/reverseProspecting.js'
import { tenant } from '../../config/tenant.config.js'
import config from '../../config.js'
import type { McpContext } from '../context.js'
import { serverSite } from '../site.js'
import { takeHeavySlot } from '../rateLimit.js'
import { loadListing, candidateFromListing, listingEngagement, listingPeople } from '../listingSignals.js'
import { searchCoversArea, browsingCoversArea, type AreaAsk } from '../prospectMatch.js'
import { jsonResult, clampLimit, assertLeads, type McpAuth } from './helpers.js'

export function registerProspectTools(server: McpServer, ctx: McpContext, auth: McpAuth): void {
  server.registerTool(
    'listing_engagement',
    {
      title: 'Website activity on a listing',
      description:
        'How a listing is doing on this website: visitors in the last 7/30/90 days, signed-in views, people who ' +
        'saved it, tour requests and shares (90 days), and what its visitors also looked at. No lead names (use ' +
        'listing_prospects for people).',
      inputSchema: { mlsNumber: z.string() },
    },
    async ({ mlsNumber }) => jsonResult({ site: serverSite(), ...(await listingEngagement(mlsNumber.trim())) }),
  )

  server.registerTool(
    'listing_prospects',
    {
      title: 'Buyers for a listing (reverse prospecting)',
      description:
        'Who to send a home to: buyers in our database whose saved search or recent browsing fits it (area, price ' +
        '±10%, beds), plus signed-in people who viewed or saved it, each with who owns them in SureSend. Closed, ' +
        'trash, archived and Do Not Contact leads are left out. Use for a new listing, a price drop or an open house. ' +
        'Pass price to see who fits at a new price.',
      inputSchema: {
        mlsNumber: z.string(),
        price: z.number().positive().optional().describe('Match buyers at this price instead of the list price'),
        limit: z.number().int().min(1).max(100).optional(),
      },
    },
    async ({ mlsNumber, price, limit }) => {
      assertLeads(auth)
      takeHeavySlot(auth, 'listing_prospects')
      const listing = await loadListing(ctx, mlsNumber.trim())
      const home = candidateFromListing(listing, price)
      if (!home) throw new Error('This listing has no price to match buyers against; pass price.')
      const [buyers, people] = await Promise.all([buyersForHome(home), listingPeople(home.mlsNumber)])
      const fitEmails = new Set(buyers.map((b) => b.email))
      const engaged = []
      const dnc = config.suresend.apiToken ? await doNotContactPondIds().catch(() => new Set<string>()) : new Set<string>()
      for (const p of people.filter((x) => !fitEmails.has(x.email)).slice(0, 40)) {
        let crm: Awaited<ReturnType<typeof findPersonRoutingByEmail>> = null
        try {
          crm = config.suresend.apiToken ? await findPersonRoutingByEmail(p.email) : null
        } catch {
          // Show them without CRM facts.
        }
        if (crm?.stage && SKIP_STAGE_RE.test(crm.stage)) continue
        if (crm?.pondId && dnc.has(crm.pondId)) continue
        engaged.push({ ...p, stage: crm?.stage, inCrm: Boolean(crm) })
      }
      const max = clampLimit(limit, 25, 100)
      return jsonResult({
        site: serverSite(),
        listing: {
          mlsNumber: home.mlsNumber,
          address: home.address,
          listPrice: listing['listPrice'],
          matchedAtPrice: home.listPrice,
          status: listing['status'],
          url: `${tenant.brand.siteUrl}/listing/${home.mlsNumber}`,
        },
        fitBuyers: { count: buyers.length, buyers: buyers.slice(0, max) },
        viewedOrSaved: { count: engaged.length, people: engaged.slice(0, max) },
        note: 'Owner kinds: mine/agent = assigned agent, pond = in a pond, unassigned, not_in_crm.',
      })
    },
  )

  server.registerTool(
    'area_prospects',
    {
      title: 'Buyers looking in an area',
      description:
        "Who's searching an area at a price ('who's looking in Boca Raton $500K to $800K', 'buyers in 33487'): " +
        'active saved searches that cover the city or ZIP and overlap the price, and buyers who viewed 2+ homes in ' +
        'the ZIP in 60 days at a similar price. Saved-search polygons count only when a ZIP or city also matches.',
      inputSchema: {
        cities: z.array(z.string()).max(10).optional(),
        zips: z.array(z.string().regex(/^\d{5}$/)).max(20).optional(),
        minPrice: z.number().positive().optional(),
        maxPrice: z.number().positive().optional(),
        minBeds: z.number().int().min(0).max(10).optional(),
        withCrm: z.boolean().optional().describe('Look up SureSend stage/owner for the first 50 (default true)'),
        limit: z.number().int().min(1).max(200).optional(),
      },
    },
    async ({ cities, zips, minPrice, maxPrice, minBeds, withCrm, limit }) => {
      assertLeads(auth)
      if (!cities?.length && !zips?.length) throw new Error('Pass at least one city or ZIP.')
      if (minPrice && maxPrice && minPrice > maxPrice) throw new Error('minPrice is above maxPrice.')
      takeHeavySlot(auth, 'area_prospects')
      const ask: AreaAsk = { cities: cities ?? [], zips: zips ?? [], minPrice, maxPrice, minBeds }
      const sig = await cachedFhfSignals()
      const found = new Map<string, { email: string; name?: string; lastActivityAt?: Date; reasons: string[] }>()
      const add = (userId: string, reason: string) => {
        const u = sig.userById.get(userId)
        if (!u) return
        const row = found.get(u.email) ?? { email: u.email, name: u.name, lastActivityAt: u.lastActivityAt, reasons: [] }
        if (!row.reasons.includes(reason)) row.reasons.push(reason)
        found.set(u.email, row)
      }
      for (const s of sig.searches) {
        const reason = searchCoversArea(s as { filters?: Record<string, unknown>; name?: string }, ask)
        if (reason) add(String(s['userId']), reason)
      }
      for (const [userId, profile] of sig.profiles) {
        const reason = browsingCoversArea(profile, ask)
        if (reason) add(userId, reason)
      }
      const rows = [...found.values()].sort(
        (a, b) => b.reasons.length - a.reasons.length || (b.lastActivityAt?.getTime() ?? 0) - (a.lastActivityAt?.getTime() ?? 0),
      )
      const max = clampLimit(limit, 50, 200)
      const out: Array<(typeof rows)[number] & { stage?: string; inCrm?: boolean }> = []
      const dnc = withCrm !== false && config.suresend.apiToken ? await doNotContactPondIds().catch(() => new Set<string>()) : null
      let looked = 0
      for (const r of rows) {
        if (out.length >= max) break
        if (dnc && looked < 50) {
          looked++
          let crm: Awaited<ReturnType<typeof findPersonRoutingByEmail>> = null
          try {
            crm = await findPersonRoutingByEmail(r.email)
          } catch {
            // keep without CRM facts
          }
          if (crm?.stage && SKIP_STAGE_RE.test(crm.stage)) continue
          if (crm?.pondId && dnc.has(crm.pondId)) continue
          out.push({ ...r, stage: crm?.stage, inCrm: Boolean(crm) })
        } else out.push(r)
      }
      return jsonResult({
        site: serverSite(),
        criteria: ask,
        matching: rows.length,
        returned: out.length,
        buyers: out,
        note: 'Closed, trash, archived and Do Not Contact leads are removed among the ones looked up in SureSend.',
      })
    },
  )
}

