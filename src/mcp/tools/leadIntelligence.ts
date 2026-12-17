import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { McpContext } from '../context.js'
import { jsonResult, assertLeads, type McpAuth } from './helpers.js'
import { latestWhoToCall } from '../../services/whoToCall.js'
import { LEAD_EVENT_KINDS, listLeadEvents } from '../../services/leadEvents.js'
import { trafficEmailReport } from '../../services/trafficEmailReport.js'

/**
 * Lead intelligence (Ruuster parity). SureSend changes go through the
 * crm_change_* tools (preview, then apply with confirm).
 */
export function registerLeadIntelligenceTools(server: McpServer, _ctx: McpContext, auth: McpAuth): void {
  server.registerTool(
    'who_to_call',
    {
      title: 'Who to call (latest list)',
      description:
        'Leads active on the site who nobody called, texted or emailed in SureSend lately, with counts ' +
        'by pond, stage and agent. Built daily at 7:15 AM ET (Admin > Who to Call can refresh it). ' +
        'Do Not Contact pond leads are never listed.',
      inputSchema: {
        agent: z.string().optional().describe('Only this agent (name as shown in byAgent)'),
        pond: z.string().optional().describe('Only this pond name'),
        limit: z.number().optional().describe('Leads to return, default 50'),
      },
    },
    async ({ agent, pond, limit }) => {
      assertLeads(auth)
      const run = await latestWhoToCall()
      if (!run) return jsonResult({ message: 'No list yet. Run it from Admin > Who to Call.' })
      const leads = run.leads
        .filter((l) => !agent || l.agent === agent)
        .filter((l) => !pond || l.pond === pond)
      return jsonResult({ ...run, leads: leads.slice(0, Math.min(200, Math.max(1, limit ?? 50))), matching: leads.length })
    },
  )

  server.registerTool(
    'lead_events',
    {
      title: 'Lead event feed',
      description:
        'Website lead events oldest first (favorites, tour requests, saved searches, email opens/clicks, views...). ' +
        'Pass nextCursor back as cursor to continue. Kept 90 days.',
      inputSchema: {
        cursor: z.string().optional(),
        since: z.string().optional().describe('ISO time to start at when no cursor (default 24h ago)'),
        kinds: z.array(z.enum(LEAD_EVENT_KINDS)).optional(),
        email: z.string().optional().describe("One lead's email"),
        limit: z.number().optional(),
      },
    },
    async (args) => {
      assertLeads(auth)
      return jsonResult(await listLeadEvents({ ...args, limit: Math.min(200, Math.max(1, args.limit ?? 50)) }))
    },
  )

  server.registerTool(
    'traffic_email_report',
    {
      title: 'Traffic by source + human email opens',
      description:
        'Visits (sessions), pageviews and leads by traffic source, plus emails sent, delivered, human opens ' +
        '(Apple Mail auto-opens removed) and clicks. Days are Eastern; from included, to excluded. Default last 7 days.',
      inputSchema: {
        from: z.string().optional().describe('YYYY-MM-DD'),
        to: z.string().optional().describe('YYYY-MM-DD, excluded'),
      },
    },
    async ({ from, to }) => jsonResult(await trafficEmailReport(from, to)),
  )
}
