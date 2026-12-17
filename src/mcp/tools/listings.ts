import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import config from '../../config.js'
import { tenant } from '../../config/tenant.config.js'
import type { McpContext } from '../context.js'
import { jsonResult, clampLimit, type McpAuth } from './helpers.js'
import { isCommercialListing } from '../../config/excludedPropertyTypes.js'
import {
  buildListingLinks,
  summarizeListing,
  generatePropertyUrl,
  generateLegacyPropertyUrl,
  generateDirectPropertyUrl,
} from '../pdpLinks.js'

const defaultBoardIds = (): number[] => config.settings.defaults.boardId

const addressInputShape = {
  streetNumber: z.string().optional(),
  streetName: z.string().optional(),
  streetSuffix: z.string().optional().describe('e.g. "Drive", "Ave", "Blvd"'),
  streetDirectionPrefix: z.string().optional().describe('Pre-street direction, e.g. "SW" in "1500 SW 15th St"'),
  streetDirection: z.string().optional().describe('Post-street direction, e.g. "NW" in "101 Main St NW"'),
  unitNumber: z.string().optional(),
  city: z.string().optional(),
  state: z.string().optional().describe('2-letter, e.g. "FL"'),
  zip: z.string().optional(),
}

export function registerListingTools(server: McpServer, ctx: McpContext, _auth: McpAuth): void {
  const siteUrl = tenant.brand.siteUrl

  server.registerTool(
    'search_mls_listings',
    {
      title: 'Search MLS listings',
      description:
        'Searches the MLS (Repliers: BeachesMLS 175 + SEF/Miami 177) for listings. Returns ' +
        'compact summaries — price, beds/baths, address, days on market, first photo — each ' +
        'with ready-to-use PDP links (canonical /homes/…, legacy /listing/…). Every search covers ' +
        'both MLS boards. Commercial listings and timeshare/cabana/co-ownership inventory never show.',
      inputSchema: {
        city: z.array(z.string()).optional(),
        neighborhood: z.array(z.string()).optional(),
        zip: z.array(z.string()).optional(),
        area: z.array(z.string()).optional().describe('County / larger area names'),
        minPrice: z.number().optional(),
        maxPrice: z.number().optional(),
        minBeds: z.number().optional(),
        maxBeds: z.number().optional(),
        minBaths: z.number().optional(),
        maxBaths: z.number().optional(),
        minSqft: z.number().optional(),
        maxSqft: z.number().optional(),
        propertyType: z.array(z.string()).optional().describe('e.g. ["Detached", "Apartment", "Townhouse"]'),
        class: z.array(z.enum(['residential', 'condo'])).optional(),
        type: z.enum(['sale', 'lease']).optional().describe('sale = for sale, lease = rentals'),
        status: z.array(z.string()).optional().describe('MLS status codes; defaults to ["A"] (active)'),
        waterfront: z.boolean().optional(),
        hasImages: z.boolean().optional(),
        sortBy: z.string().optional().describe('e.g. "createdOnDesc", "listPriceAsc", "listPriceDesc", "updatedOnDesc", "daysOnMarketAsc"'),
        pageNum: z.number().optional(),
        resultsPerPage: z.number().optional().describe('Max 50, default 20'),
      },
    },
    async (args) => {
      const { waterfront, resultsPerPage, pageNum, ...rest } = args
      const params: Record<string, unknown> = {
        ...rest,
        // Andy's rule: every listing search queries both boards (175 + 177).
        boardId: defaultBoardIds(),
        status: args.status ?? ['A'],
        pageNum: Math.max(1, Math.floor(pageNum ?? 1)),
        resultsPerPage: clampLimit(resultsPerPage, 20, 50),
        ...(waterfront !== undefined ? { waterfront: waterfront ? 'Y' : 'N' } : {}),
      }
      const result = await ctx.listings.search(params as never, false)
      const listings = (result.listings ?? []).map((l) => summarizeListing(l, siteUrl))
      return jsonResult({
        count: result.count,
        page: result.page,
        numPages: result.numPages,
        returned: listings.length,
        listings,
      })
    },
  )

  server.registerTool(
    'get_mls_listing',
    {
      title: 'Get MLS listing (full PDP data)',
      description:
        'Fetches one listing by MLS number — full detail: description, rooms, taxes, condo ' +
        'fees, images, open houses, agents, permissions — plus its PDP links. When boardId ' +
        'is omitted every configured board is tried in order.',
      inputSchema: {
        mlsNumber: z.string().describe('e.g. "RX-11123456" or "A11876543"'),
        boardId: z.number().optional(),
      },
    },
    async ({ mlsNumber, boardId }) => {
      const boardsToTry = boardId ? [boardId] : defaultBoardIds()
      let lastErr: unknown
      for (const board of boardsToTry) {
        try {
          const listing = await ctx.listings.single({ mlsNumber, boardId: board })
          // Commercial listings never show on the site (Andy 2026-12-16).
          if (listing && listing.mlsNumber && isCommercialListing(listing)) {
            throw new Error(`Listing "${mlsNumber}" is not available (commercial listings are not shown)`)
          }
          if (listing && listing.mlsNumber) {
            return jsonResult({
              boardId: board,
              links: buildListingLinks(
                listing.address as Record<string, unknown>,
                listing.mlsNumber,
                siteUrl,
              ),
              listing,
            })
          }
        } catch (err) {
          lastErr = err
        }
      }
      throw new Error(
        `Listing "${mlsNumber}" not found on board(s) ${boardsToTry.join(', ')}` +
          (lastErr instanceof Error ? ` — last error: ${lastErr.message}` : ''),
      )
    },
  )

  server.registerTool(
    'get_similar_listings',
    {
      title: 'Get similar listings',
      description:
        'Finds listings similar to a given MLS number (Repliers similarity engine), each ' +
        'with PDP links. Useful for “show me more like this one”.',
      inputSchema: {
        mlsNumber: z.string(),
        boardId: z.number().optional().describe('Single board; when omitted each configured board is tried until results are found'),
        radius: z.number().optional().describe('Search radius (miles)'),
        listPriceRange: z.number().optional().describe('± price band'),
        sortBy: z.string().optional(),
      },
    },
    async ({ mlsNumber, boardId, radius, listPriceRange, sortBy }) => {
      // The /similar endpoint rejects array boardIds — query one board at a time.
      const boardsToTry = boardId ? [boardId] : defaultBoardIds()
      let lastErr: unknown
      for (const board of boardsToTry) {
        try {
          const result = await ctx.listings.similar({
            propertyId: mlsNumber,
            boardId: [board],
            app_state: { user: {} },
            ...(radius !== undefined ? { radius } : {}),
            ...(listPriceRange !== undefined ? { listPriceRange } : {}),
            ...(sortBy ? { sortBy: sortBy as never } : {}),
          })
          // Repliers returns the array under `similar` (not `listings`).
          // A successful (even empty) response means the listing lives on this
          // board — return it. Only fall through to the next board on error.
          const raw = (result as Record<string, unknown>).similar
          const listings = Array.isArray(raw)
            ? raw
                .filter((l) => !isCommercialListing(l))
                .map((l) => summarizeListing(l as Record<string, unknown>, siteUrl))
            : []
          return jsonResult({ mlsNumber, boardId: board, count: listings.length, listings })
        } catch (err) {
          lastErr = err
        }
      }
      throw new Error(
        `No similar listings for "${mlsNumber}" on board(s) ${boardsToTry.join(', ')}` +
          (lastErr instanceof Error ? ` — last error: ${lastErr.message}` : ''),
      )
    },
  )

  server.registerTool(
    'get_listing_history',
    {
      title: 'Get property listing history',
      description:
        'MLS history for an address (past listings, prices, statuses) — the same data behind ' +
        'the PDP “Property History” section.',
      inputSchema: {
        streetNumber: z.string(),
        streetName: z.string().describe('Street name without number, e.g. "NW 10th Drive"'),
        city: z.string().optional(),
        zip: z.string().optional(),
        unitNumber: z.string().optional(),
        streetSuffix: z.string().optional(),
        streetDirection: z.string().optional(),
        boardId: z.number().optional(),
      },
    },
    async (input) => {
      const result = await ctx.listings.history(input)
      const history = Array.isArray(result.history)
        ? result.history
            .filter((h) => !isCommercialListing(h))
            .map((h) => summarizeListing(h as Record<string, unknown>, siteUrl))
        : []
      return jsonResult({
        subject: {
          streetNumber: result.streetNumber ?? input.streetNumber,
          streetName: result.streetName ?? input.streetName,
          city: result.city ?? input.city ?? null,
          zip: result.zip ?? input.zip ?? null,
        },
        count: history.length,
        history,
      })
    },
  )

  server.registerTool(
    'build_pdp_link',
    {
      title: 'Build PDP links for an address',
      description:
        'Pure link builder — no API call. Given address parts (and optionally an MLS ' +
        'number), returns every URL variant the site understands: canonical permanent ' +
        '/homes/… (use this one for sharing/SEO), legacy /listing/… with MLS number, and ' +
        'direct /listing/{mlsNumber}. Paths and absolute URLs are both returned.',
      inputSchema: {
        ...addressInputShape,
        mlsNumber: z.string().optional(),
      },
    },
    async (input) => {
      const { mlsNumber, ...address } = input
      const canonicalPath = generatePropertyUrl(address)
      const oneLineStreet =
        [address.streetNumber, address.streetDirectionPrefix ?? address.streetDirection, address.streetName, address.streetSuffix, address.unitNumber]
          .filter(Boolean)
          .join(' ') || undefined
      return jsonResult({
        canonical_path: canonicalPath,
        canonical_url: `${siteUrl}${canonicalPath}`,
        ...(mlsNumber
          ? {
              legacy_path: generateLegacyPropertyUrl({ street: oneLineStreet, ...address }, mlsNumber),
              legacy_url: `${siteUrl}${generateLegacyPropertyUrl({ street: oneLineStreet, ...address }, mlsNumber)}`,
              direct_path: generateDirectPropertyUrl(mlsNumber),
              direct_url: `${siteUrl}${generateDirectPropertyUrl(mlsNumber)}`,
            }
          : {}),
        site_base: siteUrl,
      })
    },
  )
}
