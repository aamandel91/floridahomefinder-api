import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { latestSeoHealth, runSeoHealth } from '../../services/seoHealth.js'
import { processOpenHouseEmails } from '../../services/openHouseEmail.js'
import { processSoldAlerts } from '../../services/soldAlerts.js'
import { runJustSoldPosts } from '../../services/justSoldPosts.js'
import { collectReport } from '../../services/adminStatsReport.js'
import {
  LEAD_EVENT_KINDS,
  createWebhook,
  deleteWebhook,
  listDeliveries,
  listWebhooks,
  rotateWebhookSecret,
  testWebhook,
  updateWebhook,
} from '../../services/leadEvents.js'
import type { McpContext } from '../context.js'
import { serverSite } from '../site.js'
import { takeHeavySlot } from '../rateLimit.js'
import { jsonResult, assertLeads, assertWrite, clampLimit, type McpAuth } from './helpers.js'

export function registerOpsTools(server: McpServer, _ctx: McpContext, auth: McpAuth): void {
  server.registerTool(
    'page_health',
    {
      title: 'Page Health (Google Search Console)',
      description:
        'Pages almost on Google page 1 and pages slipping, with clicks, impressions, position and the top query. ' +
        'Built weekly; refresh: true runs it now from Search Console (slower).',
      inputSchema: { refresh: z.boolean().optional() },
      // refresh: true rebuilds and saves the report from Search Console.
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async ({ refresh }) => {
      if (refresh) {
        takeHeavySlot(auth, 'page_health')
        return jsonResult(await runSeoHealth())
      }
      return jsonResult((await latestSeoHealth()) ?? { message: 'No Page Health report yet. Call with refresh: true.' })
    },
  )

  server.registerTool(
    'email_dry_run',
    {
      title: 'Dry run a scheduled email',
      description:
        'Counts what a scheduled job would do now WITHOUT sending or saving anything: the Friday open house email ' +
        '(buyers, with homes, skipped and why; onlyEmail for one buyer), the "homes here sold" email, or the Just ' +
        'Sold blog posts.',
      inputSchema: {
        job: z.enum(['open_house_email', 'sold_alerts', 'just_sold_posts']),
        onlyEmail: z.string().email().optional().describe('open_house_email only: one buyer'),
      },
    },
    async ({ job, onlyEmail }) => {
      takeHeavySlot(auth, 'email_dry_run')
      if (onlyEmail) assertLeads(auth)
      if (job === 'open_house_email') return jsonResult({ job, dryRun: true, ...(await processOpenHouseEmails({ dryRun: true, onlyEmail })) })
      if (job === 'sold_alerts') return jsonResult({ job, dryRun: true, ...(await processSoldAlerts({ dryRun: true })) })
      return jsonResult({ job, dryRun: true, ...(await runJustSoldPosts({ dryRun: true })) })
    },
  )

  server.registerTool(
    'site_summary',
    {
      title: 'Site summary (weekly or monthly)',
      description:
        'The admin stats email as data: sign-ups, leads, saved searches, favorites, top listings, traffic by source ' +
        'and email opens/clicks, this period vs the last.',
      inputSchema: { period: z.enum(['weekly', 'monthly']).optional() },
    },
    async ({ period }) => jsonResult({ site: serverSite(), ...(await collectReport(period ?? 'weekly')) }),
  )

  server.registerTool(
    'lead_webhooks',
    {
      title: 'Lead webhooks',
      description: 'Webhooks that get website lead events, with 24-hour delivery counts. Pass webhookId for its recent deliveries.',
      inputSchema: { webhookId: z.string().optional(), limit: z.number().int().min(1).max(200).optional() },
    },
    async ({ webhookId, limit }) => {
      assertLeads(auth)
      if (webhookId) return jsonResult({ webhookId, deliveries: await listDeliveries(webhookId, clampLimit(limit, 50, 200)) })
      return jsonResult({ webhooks: await listWebhooks() })
    },
  )

  const kinds = z.array(z.enum(LEAD_EVENT_KINDS)).min(1).optional()

  server.registerTool(
    'create_lead_webhook',
    {
      title: 'Add a lead webhook',
      description: 'Sends chosen lead events to a public https URL, signed (X-FHF-Signature). The secret is shown once on apply.',
      inputSchema: { name: z.string().min(2).max(80), url: z.string().url(), kinds },
    },
    async (a) => {
      assertWrite(auth)
      assertLeads(auth)
      return jsonResult(await createWebhook(a, `mcp:${auth.keyName ?? 'api-key'}`))
    },
  )

  server.registerTool(
    'update_lead_webhook',
    {
      title: 'Change a lead webhook',
      description: 'Rename, change URL or events, or pause (active: false) / resume a webhook.',
      inputSchema: {
        id: z.string(),
        name: z.string().min(2).max(80).optional(),
        url: z.string().url().optional(),
        kinds,
        active: z.boolean().optional(),
      },
    },
    async ({ id, ...rest }) => {
      assertWrite(auth)
      assertLeads(auth)
      return jsonResult(await updateWebhook(id, rest))
    },
  )

  server.registerTool(
    'rotate_lead_webhook_secret',
    {
      title: 'New secret for a lead webhook',
      description: 'Makes a new signing secret (shown once). The receiver must switch to it.',
      inputSchema: { id: z.string() },
    },
    async ({ id }) => {
      assertWrite(auth)
      assertLeads(auth)
      return jsonResult(await rotateWebhookSecret(id))
    },
  )

  server.registerTool(
    'delete_lead_webhook',
    {
      title: 'Delete a lead webhook',
      description: 'Deletes a webhook; its pending deliveries stop.',
      inputSchema: { id: z.string() },
    },
    async ({ id }) => {
      assertWrite(auth)
      assertLeads(auth)
      await deleteWebhook(id)
      return jsonResult({ deleted: id })
    },
  )

  server.registerTool(
    'test_lead_webhook',
    {
      title: 'Send a test event to a lead webhook',
      description: 'Sends one signed webhook.test event to the URL and reports the response.',
      inputSchema: { id: z.string() },
    },
    async ({ id }) => {
      assertWrite(auth)
      assertLeads(auth)
      return jsonResult(await testWebhook(id))
    },
  )
}
