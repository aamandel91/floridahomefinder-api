import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { statsService } from '../../services/instances.js'
import { MlsCityModel } from '../../models/City.js'
import { ZipProfileModel } from '../../models/ZipProfile.js'
import { activeCities, slugify } from '../../config/activeMarkets.js'
import { countySlugToName } from '../../validate/stats.js'
import {
  attachMatchingPages,
  bulkUpdateNeighborhoodPages,
  getCondoBuildingPagesSettings,
  NEIGHBORHOOD_BULK_ACTIONS,
  setNeighborhoodParent,
  getNeighborhoodPagesSettings,
  listNeighborhoodPagesForAdmin,
  matchingPageIds,
  mergeNeighborhoodPages,
  saveCondoBuildingPagesSettings,
  saveNeighborhoodPagesSettings,
  splitNeighborhoodName,
  updateNeighborhoodPage,
} from '../../services/neighborhoodPages.js'
import { neighborhoodPagePaths, rebuildWebPages } from '../../lib/webPageRebuild.js'
import type { McpContext } from '../context.js'
import { serverSite } from '../site.js'
import { jsonResult, assertWrite, clampLimit, type McpAuth } from './helpers.js'

/** City name or slug → the city the site has pages for. */
export async function resolveCity(input: string): Promise<{ name: string; slug: string } | null> {
  const slug = slugify(input.trim())
  const doc = await MlsCityModel.findOne({ slug, status: 'published' }).select('name slug').lean()
  if (doc) return { name: doc.name, slug: doc.slug }
  return activeCities.map((c) => ({ name: c.name, slug: slugify(c.name) })).find((c) => c.slug === slug) ?? null
}

/** County name or slug ("Palm Beach", "palm-beach-county") → name + slug. */
export function resolveCounty(input: string): { name: string; slug: string } | null {
  const raw = input.trim().toLowerCase()
  const candidates = [raw, `${slugify(raw.replace(/\s+county$/, ''))}-county`]
  for (const slug of candidates) {
    const name = countySlugToName(slug)
    if (name) return { name, slug }
  }
  return null
}

function unwrap<T>(r: T | { result: T }): T {
  return r && typeof r === 'object' && 'result' in (r as object) && 'expires' in (r as object) ? (r as { result: T }).result : (r as T)
}

const kindLabel = { neighborhood: 'neighborhood', building: 'condo building' }

/**
 * Rebuild the live pages a change touched (paths read before it, plus these
 * pages and their masters now), so the site shows it right away.
 */
async function refreshLive(before: string[], ids: unknown[]): Promise<string> {
  const n = await rebuildWebPages([...before, ...(await neighborhoodPagePaths(ids))])
  return n == null ? 'not refreshed now: the live pages update within a day' : `${n} live pages refreshed`
}

export function registerMarketPageTools(server: McpServer, _ctx: McpContext, auth: McpAuth): void {
  const actor = () => `mcp:${auth.keyName ?? 'api-key'}`

  server.registerTool(
    'market_stats',
    {
      title: 'Market stats (city, county or ZIP)',
      description:
        "The site's market numbers for a city or county (same as the market stats pages): homes for sale, under " +
        'contract, median sold price, days on market, months of supply, sale-to-list, 12-month timeline. Optional ' +
        'style (e.g. "Single Family Residence", "Condominium") or minPrice narrows it (fresh, not cached). For a ZIP: ' +
        'the ZIP profile (inventory, $/sq ft, HOA, flood share, year built) plus room-to-negotiate stats.',
      inputSchema: {
        city: z.string().optional(),
        county: z.string().optional().describe('e.g. "Palm Beach" or "palm-beach-county"'),
        zip: z.string().regex(/^\d{5}$/).optional(),
        style: z.array(z.string()).max(5).optional(),
        minPrice: z.number().positive().optional(),
        negotiation: z.boolean().optional().describe('Add buyer room-to-negotiate stats (price cuts, sale-to-list)'),
      },
    },
    async ({ city, county, zip, style, minPrice, negotiation }) => {
      const picked = [city, county, zip].filter(Boolean).length
      if (picked !== 1) throw new Error('Pass exactly one of city, county or zip.')
      if (zip) {
        const [profile, negotiate] = await Promise.all([
          ZipProfileModel.findById(zip).lean(),
          statsService.buyerNegotiation('zip', zip, zip, { zip: [zip] }),
        ])
        return jsonResult({ site: serverSite(), zip, profile, negotiation: negotiate })
      }
      const extras = minPrice != null ? { minPrice } : undefined
      if (city) {
        const c = await resolveCity(city)
        if (!c) throw new Error(`No city page for "${city}". Cities are the ones the site covers in South Florida.`)
        const [stats, negotiate] = await Promise.all([
          statsService.cityStats(c.name, c.slug, undefined, style, extras),
          negotiation ? statsService.buyerNegotiation('city', c.name, c.slug, { city: [c.name] }) : Promise.resolve(undefined),
        ])
        return jsonResult({ site: serverSite(), city: c, stats: unwrap(stats), negotiation: negotiate })
      }
      const k = resolveCounty(county!)
      if (!k) throw new Error(`Unknown county "${county}". Use Broward, Palm Beach, Miami-Dade, Martin or St. Lucie.`)
      const [stats, negotiate] = await Promise.all([
        statsService.countyStats(k.name, k.slug, undefined, style, extras),
        negotiation ? statsService.buyerNegotiation('county', k.name, k.slug, { area: [k.name] }) : Promise.resolve(undefined),
      ])
      return jsonResult({ site: serverSite(), county: k, stats: unwrap(stats), negotiation: negotiate })
    },
  )

  server.registerTool(
    'list_zip_profiles',
    {
      title: 'ZIP code profiles',
      description: 'All South Florida ZIP profiles (or one county): inventory, median list price, $/sq ft, days on market, HOA, flood share.',
      inputSchema: { county: z.string().optional() },
    },
    async ({ county }) => {
      const filter = county ? { county: new RegExp(`^${county.replace(/[^a-z .-]/gi, '')}`, 'i') } : {}
      const rows = await ZipProfileModel.find(filter).sort({ activeCount: -1 }).lean()
      return jsonResult({ count: rows.length, zips: rows.map(({ _id, ...r }) => ({ zip: _id, ...r })) })
    },
  )

  server.registerTool(
    'neighborhood_pages',
    {
      title: 'Neighborhood and condo building pages',
      description:
        'MLS neighborhood and condo building pages with status (suggested, approved, excluded), stats, whether they ' +
        'meet the price/inventory floors and are indexed. Filter by city, status, kind or text. Also returns the floors. ' +
        'Each page shows its master community (parentName) and how many sub-neighborhoods it has (subCount). A ' +
        "sub-neighborhood has no page of its own: its address goes to its master's page.",
      inputSchema: {
        city: z.string().optional().describe('City name or slug'),
        status: z.enum(['suggested', 'approved', 'excluded']).optional(),
        kind: z.enum(['neighborhood', 'building']).optional(),
        qualifies: z.boolean().optional().describe('Only pages that meet the floors'),
        q: z.string().optional(),
        group: z
          .enum(['pages', 'master', 'sub', 'none'])
          .optional()
          .describe('pages: masters and stand-alone pages (one row per live page); master: has sub-neighborhoods; sub: under a master; none: neither'),
        masterId: z.string().regex(/^[a-f0-9]{24}$/).optional().describe("Only this master's sub-neighborhoods"),
        limit: z.number().int().min(1).max(500).optional(),
      },
    },
    async ({ city, status, kind, qualifies, q, group, masterId, limit }) => {
      const citySlug = city ? (await resolveCity(city))?.slug ?? slugify(city) : undefined
      const max = clampLimit(limit, 100, 500)
      const res = await listNeighborhoodPagesForAdmin({ citySlug, status, kind, qualifies, q, group, parentId: masterId, limit: max })
      return jsonResult({
        settings: res.settings,
        buildingSettings: res.buildingSettings,
        count: res.pages.length,
        pages: res.pages.slice(0, max).map((p) => ({ ...p, id: String(p._id), kindLabel: kindLabel[p.kind as keyof typeof kindLabel] })),
      })
    },
  )

  server.registerTool(
    'update_neighborhood_page',
    {
      title: 'Change a neighborhood or building page',
      description:
        'Approve, exclude or rename a page, change its URL slug, kind, write-up, or which MLS spellings it covers. ' +
        "On a master community, matchWords are the words that put new MLS names under it in the nightly check.",
      inputSchema: {
        id: z.string(),
        name: z.string().min(2).max(120).optional(),
        slug: z.string().regex(/^[a-z0-9-]+$/).optional(),
        status: z.enum(['suggested', 'approved', 'excluded']).optional(),
        kind: z.enum(['neighborhood', 'building']).optional(),
        writeUp: z.string().max(10000).optional(),
        writeUpStatus: z.enum(['none', 'draft', 'approved']).optional(),
        mlsNames: z.array(z.string()).min(1).max(50).optional(),
        matchWords: z.array(z.string().trim().min(3).max(60)).max(20).optional(),
      },
    },
    async ({ id, ...edit }) => {
      assertWrite(auth)
      const was = await neighborhoodPagePaths([id])
      const r = await updateNeighborhoodPage(id, edit as never, actor())
      if (!r) throw new Error('No page with this id')
      if ('error' in r) throw new Error(r.error)
      return jsonResult({ updated: r, livePages: await refreshLive(was, [id]) })
    },
  )

  server.registerTool(
    'merge_neighborhood_pages',
    {
      title: 'Merge neighborhood pages',
      description:
        'Moves the MLS spellings of the source pages (same city) into the target page and deletes the sources. ' +
        "Ask the person for the final page's name first (and URL, kind, Google title/description, write-up if they " +
        'want them changed): the merge sets them in the same step. Old URLs redirect to the page kept.',
      inputSchema: {
        targetId: z.string(),
        sourceIds: z.array(z.string()).min(1).max(20),
        name: z.string().trim().min(2).max(80).describe('Final page name, as the person picked it'),
        slug: z.string().regex(/^[a-z0-9-]+$/).max(80).optional().describe('Final URL slug (may be a merged page\'s)'),
        kind: z.enum(['neighborhood', 'building']).optional(),
        seoTitle: z.string().max(200).optional(),
        seoDescription: z.string().max(400).optional(),
        writeUp: z.string().max(10000).optional(),
        writeUpStatus: z.enum(['none', 'draft', 'approved']).optional(),
      },
    },
    async ({ targetId, sourceIds, ...final }) => {
      assertWrite(auth)
      // The merged-away addresses now redirect to the page kept.
      const was = await neighborhoodPagePaths([targetId, ...sourceIds])
      const r = await mergeNeighborhoodPages(targetId, sourceIds, final, actor())
      if (!r) throw new Error('No target page with this id')
      if ('error' in r) throw new Error(r.error)
      return jsonResult({ merged: r, livePages: await refreshLive(was, [targetId]) })
    },
  )

  server.registerTool(
    'set_neighborhood_master',
    {
      title: 'Put neighborhood pages under a master community',
      description:
        'One page per master community (Heron Bay over Heron Bay East, The Falls at Heron Bay, ...): the master page ' +
        "shows every sub-neighborhood's homes, in any city, and a sub's address goes to the master. masterId: the " +
        'master (any page in any city that is not itself under one), or null to take the pages off their master. To ' +
        'make a sub the new master, pass the old master and its other subs as ids. The nightly MLS check never undoes ' +
        "this. Counts update on apply. Ask the person for the master page's final name first (and URL, Google " +
        'title/description if they want them changed): they are set in the same step. Its current name is fine if they say so.',
      inputSchema: {
        ids: z.array(z.string().regex(/^[a-f0-9]{24}$/)).min(1).max(500),
        masterId: z.string().regex(/^[a-f0-9]{24}$/).nullable(),
        masterName: z.string().trim().min(2).max(80).optional().describe("The master page's final name (needed with a masterId)"),
        masterSlug: z.string().regex(/^[a-z0-9-]+$/).max(80).optional(),
        masterSeoTitle: z.string().max(200).optional(),
        masterSeoDescription: z.string().max(400).optional(),
      },
    },
    async ({ ids, masterId, masterName, masterSlug, masterSeoTitle, masterSeoDescription }) => {
      assertWrite(auth)
      if (masterId && !masterName) throw new Error("Pick the master page's final name first (masterName)")
      const was = await neighborhoodPagePaths([...ids, ...(masterId ? [masterId] : [])])
      // The master's name and details first: a taken URL stops everything before any page moves.
      if (masterId) {
        const m = await updateNeighborhoodPage(
          masterId,
          {
            name: masterName,
            ...(masterSlug ? { slug: masterSlug } : {}),
            ...(masterSeoTitle != null ? { seoTitle: masterSeoTitle } : {}),
            ...(masterSeoDescription != null ? { seoDescription: masterSeoDescription } : {}),
          },
          actor(),
        )
        if (!m) throw new Error('Master community not found')
        if ('error' in m) throw new Error(m.error)
      }
      const r = await setNeighborhoodParent(ids, masterId)
      if ('error' in r) throw new Error(r.error)
      return jsonResult({ ...r, livePages: await refreshLive(was, [...ids, masterId]) })
    },
  )

  server.registerTool(
    'attach_matching_to_master',
    {
      title: "Put every page with a master's match words under it",
      description:
        "Admin \"Add every match now\": every page in the master's cities whose name or MLS names have its match words " +
        '(or its name) goes under it. Pages already under a master, masters and excluded pages stay put. The preview ' +
        'lists the pages it would move.',
      inputSchema: { masterId: z.string().regex(/^[a-f0-9]{24}$/) },
    },
    async ({ masterId }) => {
      assertWrite(auth)
      const found = await matchingPageIds(masterId)
      const r = await attachMatchingPages(masterId)
      if ('error' in r) throw new Error(r.error)
      return jsonResult({ ...r, livePages: await refreshLive([], [masterId, ...('ids' in found ? found.ids : [])]) })
    },
  )

  server.registerTool(
    'bulk_update_neighborhood_pages',
    {
      title: 'Change many neighborhood pages at once',
      description:
        'One change to up to 500 pages: approve (make live), exclude (take off the site), review (back to suggested), ' +
        'kind-neighborhood, kind-building, or approve-write-up (only pages that have a write-up).',
      inputSchema: {
        ids: z.array(z.string().regex(/^[a-f0-9]{24}$/)).min(1).max(500),
        action: z.enum(NEIGHBORHOOD_BULK_ACTIONS),
      },
    },
    async ({ ids, action }) => {
      assertWrite(auth)
      const r = await bulkUpdateNeighborhoodPages(ids, action, actor())
      return jsonResult({ ...r, livePages: await refreshLive([], ids) })
    },
  )

  server.registerTool(
    'split_neighborhood_name',
    {
      title: 'Split one MLS spelling into its own page',
      description: 'Moves one MLS spelling off a page into a new suggested page.',
      inputSchema: { id: z.string(), mlsName: z.string() },
    },
    async ({ id, mlsName }) => {
      assertWrite(auth)
      const r = await splitNeighborhoodName(id, mlsName)
      if (!r) throw new Error('Page not found, the spelling is not on it, or it is the only spelling')
      return jsonResult({ newPage: r, livePages: await refreshLive([], [id]) })
    },
  )

  server.registerTool(
    'set_page_floors',
    {
      title: 'Set neighborhood / building page floors',
      description:
        'The minimums a page must meet to be indexed: neighborhoods (12-month median sale price, homes for sale) and ' +
        'condo buildings (median sale price, sales, months). Fields left out keep their value.',
      inputSchema: {
        neighborhoodMinMedianPrice: z.number().int().min(0).optional(),
        neighborhoodMinActive: z.number().int().min(0).max(100).optional(),
        buildingMinMedianPrice: z.number().int().min(0).optional(),
        buildingMinSales: z.number().int().min(0).max(100).optional(),
        buildingMonths: z.number().int().min(1).max(60).optional(),
      },
    },
    async (a) => {
      assertWrite(auth)
      const [n, b] = await Promise.all([getNeighborhoodPagesSettings(), getCondoBuildingPagesSettings()])
      const out: Record<string, unknown> = {}
      if (a.neighborhoodMinMedianPrice != null || a.neighborhoodMinActive != null) {
        out['neighborhood'] = await saveNeighborhoodPagesSettings(
          { minMedianPrice: a.neighborhoodMinMedianPrice ?? n.minMedianPrice, minActive: a.neighborhoodMinActive ?? n.minActive },
          actor(),
        )
      }
      if (a.buildingMinMedianPrice != null || a.buildingMinSales != null || a.buildingMonths != null) {
        out['building'] = await saveCondoBuildingPagesSettings(
          {
            minMedianPrice: a.buildingMinMedianPrice ?? b.minMedianPrice,
            minSales: a.buildingMinSales ?? b.minSales,
            months: a.buildingMonths ?? b.months,
          },
          actor(),
        )
      }
      if (!Object.keys(out).length) throw new Error('Pass at least one floor to change.')
      return jsonResult(out)
    },
  )
}

