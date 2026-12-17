import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { McpContext } from '../context.js'
import {
  assertLeads,
  assertWrite,
  jsonResult,
  resolveClubObjectId,
  type McpAuth,
} from './helpers.js'
import { ClubModel } from '../../models/Club.js'
import {
  countParcelsInMapPolygon,
  extractBuildingFacts,
  lookupPublicRecordByPoint,
  publicRecordSanityFlags,
} from '../../services/publicRecord.js'

function ringsToMapJson(rings: unknown): string | null {
  if (!Array.isArray(rings) || !rings.length) return null
  const closed = (rings as [number, number][][])
    .filter((ring) => Array.isArray(ring) && ring.length >= 3)
    .map((ring) => {
      const first = ring[0]!
      const last = ring[ring.length - 1]!
      if (first[0] !== last[0] || first[1] !== last[1]) {
        return [...ring, first]
      }
      return ring
    })
  if (!closed.length) return null
  return JSON.stringify(closed)
}

export function registerPublicRecordTools(
  server: McpServer,
  _ctx: McpContext,
  auth: McpAuth,
): void {
  server.registerTool(
    'lookup_public_record',
    {
      title: 'Lookup public-record parcel',
      description:
        'Point lookup against Repliers PublicRecord (assessor). ' +
        'By default omits ownerFullName. Pass includeOwner=true only for ' +
        'admin farming — then log outreach in SureSend before any contact (DNC/TCPA).',
      inputSchema: {
        lat: z.number(),
        long: z.number(),
        includeOwner: z
          .boolean()
          .optional()
          .describe('Include ownerFullName (write-scoped keys only)'),
      },
    },
    async (args) => {
      const includeOwner = args.includeOwner === true
      if (includeOwner) {
        // Owner names: same bar as before (write) plus the leads scope.
        assertWrite(auth)
        assertLeads(auth)
      }
      const locations = await lookupPublicRecordByPoint(args.lat, args.long, {
        includeOwner,
      })
      return jsonResult({
        locations: locations.map((loc) => {
          const facts = extractBuildingFacts(loc)
          return {
            locationId: loc.locationId,
            name: loc.name,
            address: loc.address,
            apn: loc.publicRecord?.apn ?? null,
            yearBuiltActual: facts.yearBuilt,
            totalBuildingSqft: facts.sqft,
            ...(includeOwner ? { ownerFullName: facts.ownerFullName } : {}),
          }
        }),
        note: includeOwner
          ? 'Owner names are admin-only. Log in SureSend before outreach (DNC/TCPA).'
          : undefined,
      })
    },
  )

  server.registerTool(
    'count_club_parcels',
    {
      title: 'Count parcels inside a club boundary',
      description:
        'Returns an internal parcel count for a club (Repliers PublicRecord inside the club boundary). ' +
        'Do NOT publish this number on public pages until the team reviews it.',
      inputSchema: {
        club: z.string().describe('Club Mongo id or slug'),
      },
    },
    async (args) => {
      const clubId = await resolveClubObjectId(args.club)
      if (!clubId) throw new Error(`Club not found: ${args.club}`)
      const club = await ClubModel.findById(clubId)
        .select({ name: 1, slug: 1, boundary: 1 })
        .lean()
      if (!club) throw new Error(`Club not found: ${args.club}`)
      const mapJson = ringsToMapJson(
        (club as { boundary?: unknown }).boundary,
      )
      if (!mapJson) {
        throw new Error('Club has no boundary polygon')
      }
      const { parcelCount, pagesCapped } = await countParcelsInMapPolygon(mapJson)
      return jsonResult({
        clubId: String(clubId),
        name: (club as { name?: string }).name,
        slug: (club as { slug?: string }).slug,
        parcelCount,
        pagesCapped,
        publicDisplay: false,
        note: 'Internal only — confirm with the team before showing on public club pages.',
      })
    },
  )

  server.registerTool(
    'sanity_check_comp_public_record',
    {
      title: 'Sanity-check a CMA comp vs public record',
      description:
        'Looks up public-record sqft / year built for a comp pin and flags MLS mismatches ' +
        '(>30% sqft or >10 years). Assessed value is never returned as market value.',
      inputSchema: {
        lat: z.number(),
        long: z.number(),
        mlsSqft: z.number().optional(),
        mlsYearBuilt: z.number().optional(),
      },
    },
    async (args) => {
      const locations = await lookupPublicRecordByPoint(args.lat, args.long, {
        includeOwner: false,
      })
      const facts = extractBuildingFacts(locations[0])
      const flags = publicRecordSanityFlags({
        mlsSqft: args.mlsSqft,
        mlsYearBuilt: args.mlsYearBuilt,
        recordSqft: facts.sqft,
        recordYearBuilt: facts.yearBuilt,
      })
      return jsonResult({
        matched: Boolean(locations[0]),
        recordSqft: facts.sqft,
        recordYearBuilt: facts.yearBuilt,
        ...flags,
      })
    },
  )
}
