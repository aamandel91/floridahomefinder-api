import { z } from 'zod'
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { AdminSettingModel } from '../../models/AdminSetting.js'
import type { SearchAreaConfig } from '../../types/searchArea.js'
import type { PpcRegistrationSettings, OrganicRegistrationSettings } from '../../services/adminSettings.js'
import type { McpContext } from '../context.js'
import { jsonResult, assertWrite, type McpAuth } from './helpers.js'

// ── Keep in sync with backend/src/routes/publicSettings.ts ───────────────────
// Duplicated here instead of imported: that route module imports
// services/instances.ts, whose import-time side effects (stdout logger etc.)
// would corrupt the MCP stdio transport.
const CTA_KEY = 'cta_settings'
const LINK_SETTINGS_KEY = 'link_settings'
const CUSTOM_LINK_SECTIONS_KEY = 'custom_link_sections'

const DEFAULT_CTA_SETTINGS = {
  homeEvalBanner: {
    enabled: true,
    eyebrow: 'Thinking of Selling?',
    title: 'Need to sell your current home?',
    subtitle: 'Find out how much it will sell for today!',
    buttonLabel: 'Home Evaluation',
    buttonUrl: '/home-value',
    pages: { home: true, area: true, city: true, club: true, property: true },
  },
  searchCtaCard: {
    enabled: true,
    ctas: [
      {
        eyebrow: 'Ready to Buy?',
        headline: 'Get Pre-Approved',
        sub: 'Know your buying power before you make an offer.',
        buttonLabel: 'Get Pre-Approved',
        buttonUrl: '/home-value',
      },
      {
        eyebrow: 'Selling Your Home?',
        headline: 'Get a Cash Offer',
        sub: 'Find out what your home is worth, fast.',
        buttonLabel: 'Get Cash Offer',
        buttonUrl: '/home-value',
      },
    ],
  },
  mortgagePartner: {
    enabled: false,
    companyName: '',
    nmlsNumber: '',
    logoUrl: '',
    tagline: '',
    ctaLabel: 'Ask a Lender',
    ctaUrl: '/contact',
    crmUserId: '',
  },
  insurancePartner: {
    enabled: false,
    companyName: '',
    licenseNumber: '',
    logoUrl: '',
    tagline: '',
    ctaLabel: 'Get a Quote',
    ctaUrl: '/contact',
  },
  agentCta: { enabled: false, name: '', phone: '', email: '', brokerage: '', photoUrl: '' },
}

const DEFAULT_LINK_SETTINGS = {
  sections: {
    areas: true,
    clubs: true,
    neighborhoods: true,
    zipCodes: true,
    cities: true,
    marketStats: true,
    blogs: true,
    relatedReading: true,
    popularSearches: true,
    browseByType: true,
    quickActions: true,
  },
  propertyTypes: {
    'single-family-homes': true,
    'condos': true,
    'townhomes': true,
    'multi-family': true,
    'rentals': true,
    'land': true,
    'luxury': true,
    'waterfront': true,
    'ocean-access': true,
    'country-club': true,
    'pool-homes': true,
    'new-construction': true,
    'gated-communities': true,
    '55-plus': true,
    'one-story': true,
    'two-story': true,
    'one-acre-plus': true,
    'pet-friendly-condos': true,
    'no-hoa': true,
    'fha-approved': true,
    'va-approved': true,
    'foreclosures': true,
  },
} as const

function mergeLinkSettings(stored: { sections?: Record<string, boolean>; propertyTypes?: Record<string, boolean> }) {
  return {
    sections: { ...DEFAULT_LINK_SETTINGS.sections, ...(stored.sections ?? {}) },
    propertyTypes: { ...DEFAULT_LINK_SETTINGS.propertyTypes, ...(stored.propertyTypes ?? {}) },
  }
}

async function readSettingValue(key: string): Promise<unknown> {
  const doc = await AdminSettingModel.findOne({ key }).lean()
  if (!doc) return undefined
  return typeof doc.value === 'string' ? JSON.parse(doc.value) : doc.value
}

export function registerSettingsTools(server: McpServer, ctx: McpContext, auth: McpAuth): void {
  const { adminSettings } = ctx

  // ── Generic key/value settings ─────────────────────────────────────────────

  server.registerTool(
    'admin_settings_list',
    {
      title: 'List admin settings',
      description:
        'Lists every key stored in the AdminSetting collection (site-wide configuration ' +
        'managed from the admin panel: cta_settings, link_settings, custom_link_sections, ' +
        'search_area, ppc_registration_required, organic_registration_required, etc.). ' +
        'Returns key, description, updatedBy, timestamps and the full JSON value.',
    },
    async () => {
      const docs = await AdminSettingModel.find().sort({ key: 1 }).lean()
      return jsonResult(
        docs.map((d) => ({
          key: d.key,
          description: d.description ?? null,
          updatedBy: d.updatedBy ?? null,
          updatedAt: d.updatedAt,
          value: typeof d.value === 'string' ? JSON.parse(d.value) : d.value,
        })),
      )
    },
  )

  server.registerTool(
    'admin_setting_get',
    {
      title: 'Get one admin setting',
      description: 'Reads a single admin setting by key. Returns null when the key is not stored.',
      inputSchema: { key: z.string().describe('Setting key, e.g. "cta_settings"') },
    },
    async ({ key }) => {
      const setting = await adminSettings.getSetting(key)
      return jsonResult(setting)
    },
  )

  server.registerTool(
    'admin_setting_update',
    {
      title: 'Create or update an admin setting',
      description:
        'Upserts an arbitrary admin setting key. Prefer the dedicated tools ' +
        '(update_cta_settings, update_link_settings, update_search_area, …) when one exists — ' +
        'they validate and merge correctly. Values are stored as JSON.',
      inputSchema: {
        key: z.string(),
        value: z.unknown().describe('JSON value to store'),
        description: z.string().optional(),
      },
    },
    async ({ key, value, description }) => {
      assertWrite(auth)
      const existing = await AdminSettingModel.findOne({ key }).lean()
      if (!existing && description !== undefined) {
        await adminSettings.createSetting(key, value, description, `mcp:${auth.keyName ?? 'api-key'}`)
      } else {
        await adminSettings.updateSetting(key, value, `mcp:${auth.keyName ?? 'api-key'}`)
      }
      return jsonResult(await adminSettings.getSetting(key))
    },
  )

  // ── CTA settings (admin panel → CTAs page) ─────────────────────────────────

  server.registerTool(
    'get_cta_settings',
    {
      title: 'Get CTA settings',
      description:
        'Returns the site call-to-action configuration (home-eval banner, search CTA cards, ' +
        'mortgage/insurance partner blocks, agent CTA), deep-merged over built-in defaults.',
    },
    async () => {
      const value = (await readSettingValue(CTA_KEY)) as Record<string, never> | undefined
      const v = value ?? {}
      return jsonResult({
        homeEvalBanner: {
          ...DEFAULT_CTA_SETTINGS.homeEvalBanner,
          ...(v as any).homeEvalBanner,
          pages: { ...DEFAULT_CTA_SETTINGS.homeEvalBanner.pages, ...((v as any).homeEvalBanner?.pages ?? {}) },
        },
        searchCtaCard: { ...DEFAULT_CTA_SETTINGS.searchCtaCard, ...(v as any).searchCtaCard },
        mortgagePartner: { ...DEFAULT_CTA_SETTINGS.mortgagePartner, ...(v as any).mortgagePartner },
        insurancePartner: { ...DEFAULT_CTA_SETTINGS.insurancePartner, ...(v as any).insurancePartner },
        agentCta: { ...DEFAULT_CTA_SETTINGS.agentCta, ...(v as any).agentCta },
      })
    },
  )

  server.registerTool(
    'update_cta_settings',
    {
      title: 'Update CTA settings',
      description:
        'Replaces the CTA configuration. Send the complete object (as returned by ' +
        'get_cta_settings) with your edits — this is a full-document replace, matching the ' +
        'admin panel behavior.',
      inputSchema: {
        settings: z.record(z.unknown()).describe('Complete CTA settings object'),
      },
    },
    async ({ settings }) => {
      assertWrite(auth)
      await adminSettings.updateSetting(CTA_KEY, settings, `mcp:${auth.keyName ?? 'api-key'}`)
      return jsonResult({ ok: true })
    },
  )

  // ── Link settings (admin panel → SEO Links page) ───────────────────────────

  server.registerTool(
    'get_link_settings',
    {
      title: 'Get SEO link settings',
      description:
        'Returns which internal-link sections (areas, clubs, neighborhoods, zipCodes, cities, ' +
        'marketStats, blogs, relatedReading, popularSearches, browseByType, quickActions) and ' +
        'which /{city}/{slug} property-type pages are enabled. Disabled sections are also ' +
        'excluded from robots.txt and sitemaps.',
    },
    async () => {
      const stored = (await readSettingValue(LINK_SETTINGS_KEY)) as Parameters<typeof mergeLinkSettings>[0] | undefined
      return jsonResult(mergeLinkSettings(stored ?? {}))
    },
  )

  server.registerTool(
    'update_link_settings',
    {
      title: 'Update SEO link settings',
      description:
        'Toggles internal-link sections and/or property-type pages. Pass only the keys you ' +
        'want to change — they are merged into the current settings.',
      inputSchema: {
        sections: z.record(z.boolean()).optional(),
        propertyTypes: z.record(z.boolean()).optional(),
      },
    },
    async ({ sections, propertyTypes }) => {
      assertWrite(auth)
      const stored = (await readSettingValue(LINK_SETTINGS_KEY)) as Parameters<typeof mergeLinkSettings>[0] | undefined
      const current = mergeLinkSettings(stored ?? {})
      const updated = {
        sections: { ...current.sections, ...(sections ?? {}) },
        propertyTypes: { ...current.propertyTypes, ...(propertyTypes ?? {}) },
      }
      await adminSettings.updateSetting(LINK_SETTINGS_KEY, updated, `mcp:${auth.keyName ?? 'api-key'}`)
      return jsonResult(updated)
    },
  )

  // ── Custom link sections ───────────────────────────────────────────────────

  server.registerTool(
    'get_custom_link_sections',
    {
      title: 'Get custom link sections',
      description: 'Returns the admin-defined custom internal-link sections (footer/sidebar link blocks).',
    },
    async () => {
      const value = await readSettingValue(CUSTOM_LINK_SECTIONS_KEY)
      return jsonResult({ sections: Array.isArray(value) ? value : [] })
    },
  )

  server.registerTool(
    'set_custom_link_sections',
    {
      title: 'Replace custom link sections',
      description: 'Replaces the full list of custom internal-link sections.',
      inputSchema: {
        sections: z.array(z.record(z.unknown())).describe('Array of custom section objects'),
      },
    },
    async ({ sections }) => {
      assertWrite(auth)
      await adminSettings.updateSetting(CUSTOM_LINK_SECTIONS_KEY, sections, `mcp:${auth.keyName ?? 'api-key'}`)
      return jsonResult({ sections })
    },
  )

  // ── Search area (admin panel → Search Area page) ───────────────────────────

  server.registerTool(
    'get_search_area',
    {
      title: 'Get search-area configuration',
      description:
        'Returns the geographic scope of the whole site: selected counties/cities, ' +
        'include/exclude polygons and derived bounds. All listing search and location ' +
        'features are clamped to this area.',
    },
    async () => jsonResult(await adminSettings.getSearchAreaConfig()),
  )

  server.registerTool(
    'update_search_area',
    {
      title: 'Update search-area configuration',
      description:
        'Sets the site-wide geographic scope. When includePolygon is supplied its bounding ' +
        'box becomes the map clamp; otherwise bounds are geocoded from the county/city ' +
        'selection. Polygons are GeoJSON rings: [[ [lng, lat], … ]].',
      inputSchema: {
        selectedCounties: z.array(z.string()).optional(),
        selectedCities: z.array(z.string()).optional(),
        includePolygon: z.array(z.array(z.tuple([z.number(), z.number()]))).nullable().optional(),
        excludePolygon: z.array(z.array(z.tuple([z.number(), z.number()]))).nullable().optional(),
      },
    },
    async (input) => {
      assertWrite(auth)
      const updated = await adminSettings.updateSearchAreaConfig(
        input as Partial<SearchAreaConfig>,
        `mcp:${auth.keyName ?? 'api-key'}`,
      )
      return jsonResult(updated)
    },
  )

  // ── Registration gates (admin → PPC / organic registration) ───────────────

  server.registerTool(
    'get_registration_settings',
    {
      title: 'Get registration-gate settings',
      description:
        'Returns the forced-registration rules: PPC traffic (enabled, matching sources, ' +
        'view threshold) and organic traffic (enabled, view threshold).',
    },
    async () =>
      jsonResult({
        ppc: await adminSettings.getPpcRegistrationSettings(),
        organic: await adminSettings.getOrganicRegistrationSettings(),
      }),
  )

  server.registerTool(
    'update_registration_settings',
    {
      title: 'Update registration-gate settings',
      description:
        'Updates the PPC and/or organic forced-registration rules. viewThreshold is the ' +
        'number of page views before registration is required.',
      inputSchema: {
        ppc: z
          .object({
            enabled: z.boolean(),
            sources: z.array(z.string()),
            viewThreshold: z.number().int().min(1),
          })
          .optional(),
        organic: z
          .object({
            enabled: z.boolean(),
            viewThreshold: z.number().int().min(1),
          })
          .optional(),
      },
    },
    async ({ ppc, organic }) => {
      assertWrite(auth)
      const actor = `mcp:${auth.keyName ?? 'api-key'}`
      // Casts are safe: the zod schema enforces all fields present at runtime.
      if (ppc) await adminSettings.updatePpcRegistrationSettings(ppc as PpcRegistrationSettings, actor)
      if (organic) {
        // Write the key that getOrganicRegistrationSettings actually reads.
        // (The REST service writes 'organic_registration_optional' — a known
        // inconsistency we deliberately do not replicate here.)
        await adminSettings.updateSetting('organic_registration_required', organic as OrganicRegistrationSettings, actor)
      }
      return jsonResult({
        ppc: await adminSettings.getPpcRegistrationSettings(),
        organic: await adminSettings.getOrganicRegistrationSettings(),
      })
    },
  )
}
