import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { SiteUserModel } from '../../models/SiteUser.js'
import { estimateHomeValue, homeValueErrorFor } from '../../services/homeValueEstimate.js'
import { listAgentHomeValues, createAgentHomeValue, stopAgentHomeValue } from '../../services/agentHomeValues.js'
import {
  AGENT_FREQUENCIES,
  countCriteria,
  createAgentSearch,
  deleteAgentSearch,
  listLeadSearches,
  setLeadAutoSearch,
  updateAgentSearch,
  type AgentContext,
} from '../../services/agentSearches.js'
import { alertEmailStats, alertEmailHistory } from '../../services/alertEmailLog.js'
import { mlsCriteriaOptions } from '../../services/mlsCriteria.js'
import type { McpContext } from '../context.js'
import { serverSite } from '../site.js'
import { takeHeavySlot } from '../rateLimit.js'
import { loadListing } from '../listingSignals.js'
import { jsonResult, assertLeads, assertWrite, type McpAuth } from './helpers.js'

const criteriaSchema = z
  .record(z.string(), z.unknown())
  .describe(
    'MLS criteria as the saved search widget uses them, e.g. {"cities":["Boca Raton"],"price":{"min":500000,"max":800000},' +
      '"beds":{"min":3},"propertyType":"Residential","subTypes":["Single Family Residence"],"flags":{"privatePool":"Y"}}. ' +
      'See search_criteria_options for every key and value.',
  )

export function registerHomeValueSearchTools(server: McpServer, ctx: McpContext, auth: McpAuth): void {
  const agentName = () => auth.keyName || 'MCP'
  const leadCtx = async (rawEmail: string): Promise<AgentContext> => {
    const email = rawEmail.trim().toLowerCase()
    const user = await SiteUserModel.findOne({ email }).select('name phone').lean()
    return { email, fullName: user?.name, phone: user?.phone, agentName: agentName() }
  }

  // ── Home value ────────────────────────────────────────────────────────────

  server.registerTool(
    'home_value',
    {
      title: 'Home value estimate',
      description:
        "The website's home value engine (same as /home-value): recent sold comps nearby, adjusted for size, " +
        'baths, garage, lot, age and pool, a weighted median, blended with the last sale and condition; a listed home ' +
        'uses its list price rule. Pass an MLS number (facts from the listing) or an address with details. Returns ' +
        'value, range, confidence and the comps.',
      inputSchema: {
        mlsNumber: z.string().optional(),
        fullAddress: z.string().optional().describe('One line, e.g. "123 Main St, Boca Raton, FL 33432"'),
        streetNumber: z.string().optional(),
        streetName: z.string().optional(),
        unitNumber: z.string().optional(),
        city: z.string().optional(),
        zip: z.string().optional(),
        propertyType: z.string().optional().describe('e.g. "Single Family Residence", "Condominium", "Townhouse"'),
        beds: z.number().int().min(0).max(20).optional(),
        baths: z.number().min(0).max(20).optional(),
        sqft: z.number().int().positive().optional(),
        yearBuilt: z.number().int().min(1850).max(2100).optional(),
        pool: z.boolean().optional(),
        garageSpaces: z.number().int().min(0).max(10).optional(),
        lotSqft: z.number().positive().optional(),
        condition: z.enum(['dated', 'average', 'updated', 'renovated']).optional(),
      },
    },
    async (a) => {
      takeHeavySlot(auth, 'home_value')
      let body: Record<string, unknown>
      if (a.mlsNumber) {
        const l = await loadListing(ctx, a.mlsNumber.trim())
        const addr = (l['address'] || {}) as Record<string, unknown>
        const d = (l['details'] || {}) as Record<string, unknown>
        const map = (l['map'] || {}) as Record<string, unknown>
        body = {
          address: {
            streetNumber: addr['streetNumber'],
            streetName: [addr['streetDirectionPrefix'], addr['streetName']].filter(Boolean).join(' ') || undefined,
            streetSuffix: addr['streetSuffix'],
            unitNumber: addr['unitNumber'],
            city: addr['city'],
            zip: addr['zip'],
            state: 'FL',
          },
          details: {
            propertyType: d['style'] ?? d['propertyType'],
            numBedrooms: a.beds ?? (Number(d['numBedrooms']) || undefined),
            numBathrooms: a.baths ?? (Number(d['numBathrooms']) || undefined),
            sqft: a.sqft ?? (Number(d['sqft']) || undefined),
            yearBuilt: a.yearBuilt ?? (Number(d['yearBuilt']) || undefined),
            garageSpaces: a.garageSpaces ?? (Number.isFinite(Number(d['numGarageSpaces'])) ? Number(d['numGarageSpaces']) : undefined),
            lotSqft: a.lotSqft,
            swimmingPool: a.pool === undefined ? undefined : a.pool ? 'private' : 'none',
          },
          condition: a.condition,
          lat: Number(map['latitude']) || undefined,
          long: Number(map['longitude']) || undefined,
        }
      } else {
        if (!a.fullAddress && !a.city) throw new Error('Pass mlsNumber, fullAddress, or street + city.')
        body = {
          fullAddress: a.fullAddress,
          address: { streetNumber: a.streetNumber, streetName: a.streetName, unitNumber: a.unitNumber, city: a.city, zip: a.zip, state: 'FL' },
          details: {
            propertyType: a.propertyType,
            numBedrooms: a.beds,
            numBathrooms: a.baths,
            sqft: a.sqft,
            yearBuilt: a.yearBuilt,
            garageSpaces: a.garageSpaces,
            lotSqft: a.lotSqft,
            swimmingPool: a.pool === undefined ? undefined : a.pool ? 'private' : 'none',
          },
          condition: a.condition,
        }
      }
      try {
        const r = await estimateHomeValue(body)
        return jsonResult({
          site: serverSite(),
          value: r.estimate,
          low: r.estimateLow,
          high: r.estimateHigh,
          confidence: r.confidenceLabel,
          compsValue: r.compsEstimate,
          listPrice: r.listPrice,
          lastSale: r.lastSale,
          pricePerSqft: r.pricePerSqft,
          comparablesUsed: r.comparablesUsed,
          comparables: r.comparables,
          search: r.search,
        })
      } catch (err) {
        const known = homeValueErrorFor(err)
        if (known) return jsonResult({ value: null, code: known.code, message: known.message })
        throw err
      }
    },
  )

  server.registerTool(
    'home_value_alerts',
    {
      title: "A lead's home value alerts",
      description: 'Active home value alerts (emailed reports, every two weeks if on) for one lead email.',
      inputSchema: { email: z.string().email() },
    },
    async ({ email }) => {
      assertLeads(auth)
      return jsonResult({ email, alerts: await listAgentHomeValues(email) })
    },
  )

  server.registerTool(
    'create_home_value_alert',
    {
      title: 'Start home value alerts for a lead',
      description:
        'Emails the lead a home value report for their home now and (biweekly: true, default) every two weeks. ' +
        'Logged on the lead in SureSend.',
      inputSchema: {
        email: z.string().email(),
        address: z.string().min(5).describe('Street line, e.g. "123 NW 5th Ave"'),
        unit: z.string().optional(),
        city: z.string(),
        zip: z.string().regex(/^\d{5}$/),
        beds: z.number().int().min(0).max(20).optional(),
        baths: z.number().min(0).max(20).optional(),
        sqft: z.number().int().positive().optional(),
        yearBuilt: z.number().int().min(1850).max(2100).optional(),
        biweekly: z.boolean().optional(),
      },
    },
    async ({ email, ...rest }) => {
      assertWrite(auth)
      assertLeads(auth)
      const row = await createAgentHomeValue(await leadCtx(email), rest)
      return jsonResult({ created: row })
    },
  )

  server.registerTool(
    'stop_home_value_alert',
    {
      title: "Stop a lead's home value alert",
      description: 'Stops one home value alert (id from home_value_alerts).',
      inputSchema: { email: z.string().email(), id: z.string() },
    },
    async ({ email, id }) => {
      assertWrite(auth)
      assertLeads(auth)
      const ok = await stopAgentHomeValue(await leadCtx(email), id)
      if (!ok) throw new Error('No home value alert with this id for this email')
      return jsonResult({ stopped: id })
    },
  )

  // ── Saved searches ────────────────────────────────────────────────────────

  server.registerTool(
    'search_criteria_options',
    {
      title: 'Saved search criteria options',
      description: 'Every criteria key and allowed value for saved searches (statuses, types, sub-types, features, flags, quality).',
    },
    async () => jsonResult(mlsCriteriaOptions()),
  )

  server.registerTool(
    'preview_search_criteria',
    {
      title: 'Count homes for search criteria',
      description:
        'How many homes match criteria now, how many new listings a month it would send, a plain-English summary ' +
        'and a few sample homes. Check this before creating or changing a saved search.',
      inputSchema: { criteria: criteriaSchema },
    },
    async ({ criteria }) => jsonResult(await countCriteria(criteria)),
  )

  server.registerTool(
    'lead_saved_searches',
    {
      title: "A lead's saved searches",
      description:
        "One lead's saved searches (their own, agent-made and the auto-search) with criteria, status, frequency, " +
        'site, and alert emails sent/opened/clicked. Pass searchId for its last emails.',
      inputSchema: { email: z.string().email(), searchId: z.string().optional() },
    },
    async ({ email, searchId }) => {
      assertLeads(auth)
      const data = await listLeadSearches(email)
      const stats = await alertEmailStats(data.searches.map((s) => s.id))
      const history = searchId && data.searches.some((s) => s.id === searchId) ? await alertEmailHistory(searchId, 20) : undefined
      return jsonResult({
        lead: data.lead,
        searches: data.searches.map((s) => ({ ...s, emails: stats.get(s.id) ?? { emailsSent: 0, opens: 0, clicks: 0 } })),
        ...(history ? { emailHistory: history } : {}),
      })
    },
  )

  server.registerTool(
    'create_lead_saved_search',
    {
      title: 'Create a saved search for a lead',
      description:
        'Sets a website lead up on new-listing emails (instant, daily, weekly, biweekly or monthly). sendCurrentNow ' +
        'emails the current matches right away. Logged on the lead in SureSend. The lead must have a website account.',
      inputSchema: {
        email: z.string().email(),
        name: z.string().max(120).optional(),
        criteria: criteriaSchema,
        frequency: z.enum(AGENT_FREQUENCIES).optional(),
        sendCurrentNow: z.boolean().optional(),
        notes: z.string().max(120).optional(),
        cc: z.array(z.string().email()).max(5).optional().describe('Extra people who get a copy of each email'),
      },
    },
    async ({ email, ...body }) => {
      assertWrite(auth)
      assertLeads(auth)
      const lead = await leadCtx(email)
      if (!(await SiteUserModel.exists({ email: lead.email }))) throw new Error('No website account for this email')
      return jsonResult({ created: await createAgentSearch(lead, body) })
    },
  )

  server.registerTool(
    'update_lead_saved_search',
    {
      title: "Change a lead's saved search",
      description: 'Changes name, criteria, frequency or status (active/paused) of one of the lead\'s saved searches.',
      inputSchema: {
        email: z.string().email(),
        searchId: z.string(),
        name: z.string().max(120).optional(),
        criteria: criteriaSchema.optional(),
        frequency: z.enum(AGENT_FREQUENCIES).optional(),
        status: z.enum(['active', 'paused']).optional(),
        sendCurrentNow: z.boolean().optional(),
        cc: z.array(z.string().email()).max(5).optional(),
      },
    },
    async ({ email, searchId, ...body }) => {
      assertWrite(auth)
      assertLeads(auth)
      const row = await updateAgentSearch(await leadCtx(email), searchId, body)
      if (!row) throw new Error('No saved search with this id for this email')
      return jsonResult({ updated: row })
    },
  )

  server.registerTool(
    'delete_lead_saved_search',
    {
      title: "Delete a lead's saved search",
      description: "Deletes one of the lead's saved searches (deleting the auto-search turns it off).",
      inputSchema: { email: z.string().email(), searchId: z.string() },
    },
    async ({ email, searchId }) => {
      assertWrite(auth)
      assertLeads(auth)
      if (!(await deleteAgentSearch(await leadCtx(email), searchId))) throw new Error('No saved search with this id for this email')
      return jsonResult({ deleted: searchId })
    },
  )

  server.registerTool(
    'set_lead_auto_search',
    {
      title: "Turn a lead's auto-search on or off",
      description: 'The auto-search follows what the lead browses and emails matches. Turn it on or off for one lead.',
      inputSchema: { email: z.string().email(), enabled: z.boolean() },
    },
    async ({ email, enabled }) => {
      assertWrite(auth)
      assertLeads(auth)
      return jsonResult(await setLeadAutoSearch(await leadCtx(email), enabled))
    },
  )
}
