import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import config from '../../config.js'
import { tenant } from '../../config/tenant.config.js'
import { isCommercialListing } from '../../config/excludedPropertyTypes.js'
import { listUsers } from '../../services/suresend.js'
import {
  getOpenHouseRecord,
  hostFromUser,
  OPEN_HOUSE_HOURS,
  saveOpenHouseRecord,
  startRecord,
} from '../../services/openHouseSetup.js'
import type { McpContext } from '../context.js'
import { assertWrite, jsonResult, type McpAuth } from './helpers.js'
import { buildListingLinks } from '../pdpLinks.js'

const easternTime = (iso: string) =>
  new Date(iso).toLocaleString('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })

/**
 * One tool: start an open house sign-in sheet for a listing. Preview first;
 * nothing is written until confirm is true.
 */
export function registerOpenHouseTools(server: McpServer, ctx: McpContext, auth: McpAuth): void {
  server.registerTool(
    'set_up_open_house',
    {
      title: 'Set up an open house sign-in sheet',
      description:
        'Starts the open house sign-in sheet (iPad kiosk) for a listing, hosted by a team ' +
        `agent. Sign-ins go to SureSend. The sheet ends on its own ${OPEN_HOUSE_HOURS} hours ` +
        'after it starts. ALWAYS call first without confirm to preview (listing, host, link, ' +
        'end time), show that to the person, and call again with confirm: true only after ' +
        'they say yes. Without hostEmail the preview lists the team agents to pick from.',
      inputSchema: {
        mlsNumber: z.string().describe('e.g. "RX-11123456" or "A11876543"'),
        hostEmail: z.string().optional().describe('Email of the SureSend user hosting the open house'),
        confirm: z.boolean().optional().describe('true writes it; omit to preview'),
      },
      // Writes on confirm (previews itself first), so not read-only.
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    },
    async ({ mlsNumber, hostEmail, confirm }) => {
      let listing: Record<string, unknown> | null = null
      for (const board of config.settings.defaults.boardId) {
        try {
          const found = (await ctx.listings.single({ mlsNumber, boardId: board })) as Record<string, unknown>
          if (found?.['mlsNumber']) {
            listing = found
            break
          }
        } catch {
          // try the next board
        }
      }
      if (!listing) throw new Error(`Listing "${mlsNumber}" was not found.`)
      if (isCommercialListing(listing)) throw new Error('Commercial listings are not shown on the site.')

      const siteUrl = tenant.brand.siteUrl.replace(/\/$/, '')
      const links = buildListingLinks(listing['address'] as Record<string, unknown>, mlsNumber, siteUrl)
      const slug = links.canonical_path.replace(/^\/homes\//, '')
      if (!slug || slug === '/homes') throw new Error('This listing has no address to build a sign-in link.')
      const kioskUrl = `${siteUrl}/homes/${slug}/openhouse`

      const users = await listUsers()
      const team = users.map((u) => ({ name: [u.firstName, u.lastName].filter(Boolean).join(' '), email: u.email }))
      const want = hostEmail?.trim().toLowerCase()
      const host = want ? users.find((u) => u.email?.trim().toLowerCase() === want) : undefined
      const current = await getOpenHouseRecord(slug)
      const live =
        current?.published && (!current.expiresAt || Date.parse(current.expiresAt) > Date.now()) ? current : null

      if (!host) {
        return jsonResult({
          preview: true,
          listing: links.canonical_url,
          kioskUrl,
          ...(live ? { alreadyRunning: { host: live.agent.email, endsAt: easternTime(live.expiresAt || live.updatedAt) } } : {}),
          needs: want ? `No SureSend user has the email ${hostEmail}. Pick one of the team.` : 'Pick the host agent (hostEmail).',
          team,
        })
      }

      const addr = (listing['address'] || {}) as Record<string, unknown>
      const street = [addr['streetNumber'], addr['streetName'], addr['streetSuffix']].filter(Boolean).join(' ')
      const record = startRecord({
        slug,
        mlsNumber: String(listing['mlsNumber']),
        address: [street, addr['city']].filter(Boolean).join(', ') || undefined,
        agent: await hostFromUser(host),
      })
      const summary = {
        listing: links.canonical_url,
        host: `${record.agent.firstName} ${record.agent.lastName}`.trim(),
        kioskUrl,
        endsAt: easternTime(record.expiresAt!),
        ...(live ? { replaces: { host: live.agent.email, endsAt: easternTime(live.expiresAt || live.updatedAt) } } : {}),
      }
      if (!confirm) {
        return jsonResult({ preview: true, ...summary, next: 'Call again with confirm: true to start it.' })
      }
      assertWrite(auth)
      await saveOpenHouseRecord(record)
      return jsonResult({ started: true, ...summary, tip: 'Open the kiosk link on the iPad at the house.' })
    },
  )
}
