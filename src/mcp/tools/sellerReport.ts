import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { McpContext } from '../context.js'
import { takeHeavySlot } from '../rateLimit.js'
import { buildSellerReport } from '../sellerReport.js'
import { jsonResult, type McpAuth } from './helpers.js'

export function registerSellerReportTools(server: McpServer, ctx: McpContext, auth: McpAuth): void {
  server.registerTool(
    'seller_report',
    {
      title: 'Seller report (weekly listing report data)',
      description:
        "Everything for a listing's weekly seller report in one call: the home at a glance and its $/sq ft against " +
        'the comps; active, under contract, sold (last 180 days) and did-not-sell comps picked by the team rules ' +
        '(same subdivision first, then within 1 mile, then same city; same beds and size within 15%, widened to 20% or ' +
        'one more bedroom only when short, flagged; waterfront matched first; similarity score); sold prices net of ' +
        'concessions and moved to today by the ZIP $/sq ft trend (max 1%/month, not under 10 sales); ZIP days on ' +
        'market, sale-to-list, months of supply and price cuts; website visitors, saves, tour requests and buyers who ' +
        'fit; Freddie Mac rate and the payment at 1 point lower. Read rules and warnings before writing to a seller.',
      inputSchema: {
        mlsNumber: z.string(),
        radiusMiles: z.number().min(0.25).max(5).optional().describe('Default 1'),
        soldDays: z.number().int().min(30).max(365).optional().describe('Default 180'),
        maxComps: z.number().int().min(3).max(20).optional().describe('Per section, default 8'),
        includeRates: z.boolean().optional(),
        includeBuyers: z.boolean().optional(),
      },
    },
    async (input) => {
      takeHeavySlot(auth, 'seller_report')
      return jsonResult(await buildSellerReport(ctx, input))
    },
  )
}
