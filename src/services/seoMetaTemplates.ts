import RepliersService from './repliers.js'
import { SeoMetaTemplateModel } from '../models/SeoMetaTemplate.js'
import { tenant as backendTenant } from '../config/tenant.config.js'
import type {
  SeoMetaTemplate,
  SeoMetaTemplateUpsertInput,
  SeoPageType,
  TemplateContext,
  PreviewResult
} from '../types/seoMetaTemplates.js'
import { SEO_PAGE_TYPES } from '../types/seoMetaTemplates.js'

// Minimal subtype slug → label/filter map. Kept independent of the frontend
// config; if the frontend list grows, the lookup just falls back to the slug.
interface SubTypeFilter {
  label: string
  labelSingular: string
  propertyType?: string
  type?: string
  class?: string
}
const SUBTYPE_LOOKUP: Record<string, SubTypeFilter> = {
  'single-family-homes': {
    label: 'Single Family Homes',
    labelSingular: 'Single Family Home',
    propertyType: 'Detached'
  },
  condos: {
    label: 'Condos',
    labelSingular: 'Condo',
    propertyType: 'Apartment'
  },
  townhomes: {
    label: 'Townhomes',
    labelSingular: 'Townhome',
    propertyType: 'Att/Row/Twnhouse'
  },
  'multi-family': {
    label: 'Multi-Family Homes',
    labelSingular: 'Multi-Family Home',
    propertyType: 'Multi-Family'
  },
  luxury: { label: 'Luxury Homes', labelSingular: 'Luxury Home' },
  waterfront: { label: 'Waterfront Homes', labelSingular: 'Waterfront Home' },
  'pool-homes': { label: 'Pool Homes', labelSingular: 'Pool Home' },
  'new-construction': {
    label: 'New Construction Homes',
    labelSingular: 'New Construction Home'
  },
  '55-plus': { label: '55+ Homes', labelSingular: '55+ Home' },
  'gated-communities': {
    label: 'Gated Homes',
    labelSingular: 'Gated Home'
  },
  'no-hoa': { label: 'No HOA Homes', labelSingular: 'No HOA Home' },
  rentals: { label: 'Rentals', labelSingular: 'Rental' },
  land: { label: 'Lots & Land', labelSingular: 'Lot' }
}
function getSubTypeBySlug(slug: string): SubTypeFilter | undefined {
  return SUBTYPE_LOOKUP[slug]
}

const TABLE = 'seo_meta_templates'
const CACHE_TTL_MS = 60 * 1000

// Defaults used when the row doesn't exist or the user clicks "reset".
// Kept in sync with the migration seeds.
const DEFAULTS: Record<
  SeoPageType,
  { title_template: string; description_template: string }
> = {
  city: {
    title_template: '{COUNT} Homes for Sale in {CITY}, {STATE} ({YEAR})',
    description_template:
      '{COUNT} homes for sale in {CITY}, {STATE}[, median list price {MEDIAN_PRICE}].[ Last 12 months: homes sold at a median {MEDIAN_SOLD_PRICE} after {DAYS_ON_MARKET} days on market.] Updated every 15 minutes.'
  },
  city_subtype: {
    title_template: '{COUNT} {SUBTYPE_PLURAL} {INTENT_TITLE} in {CITY}, {STATE} ({YEAR})',
    description_template:
      '{COUNT} {SUBTYPE_PLURAL} {INTENT} in {CITY}, {STATE_FULL}. Every MLS listing, updated every 15 minutes.'
  },
  neighborhood: {
    title_template: '{NEIGHBORHOOD} Homes for Sale in {CITY}, {STATE}',
    description_template:
      'Browse homes for sale in {NEIGHBORHOOD}, {CITY}, {STATE_FULL}. View photos, prices, and property details on {BRAND}.'
  },
  zipcode: {
    title_template: '{COUNT} Homes for Sale in {CITY}, {STATE} {ZIP} ({YEAR})',
    description_template:
      '{COUNT} homes for sale in {CITY}, {STATE} {ZIP}[, median list price {MEDIAN_PRICE}].[ Last 12 months: homes sold at a median {MEDIAN_SOLD_PRICE} after {DAYS_ON_MARKET} days on market.] Updated every 15 minutes.'
  },
  property_type: {
    title_template: '{SUBTYPE_PLURAL} {INTENT_TITLE} in {MARKET} ({YEAR})',
    description_template:
      'Browse {SUBTYPE_PLURAL} {INTENT} across {MARKET}. View photos, prices, and property details. Every MLS listing, updated every 15 minutes.'
  },
  county: {
    title_template: 'Homes for Sale in {COUNTY} County, {STATE}',
    description_template:
      'Browse homes for sale in {COUNTY} County, {STATE_FULL}. View photos, prices, and property details on {BRAND}.'
  },
  school_elementary: {
    title_template: '{COUNT} Homes Near {SCHOOL} Elementary School | {CITY}, {STATE}',
    description_template:
      'Browse {COUNT} homes for sale near {SCHOOL} Elementary School in {CITY}, {STATE_FULL}. View photos, prices, and property details on {BRAND}.'
  },
  school_middle: {
    title_template: '{COUNT} Homes Near {SCHOOL} Middle School | {CITY}, {STATE}',
    description_template:
      'Browse {COUNT} homes for sale near {SCHOOL} Middle School in {CITY}, {STATE_FULL}. View photos, prices, and property details on {BRAND}.'
  },
  school_high: {
    title_template: '{COUNT} Homes Near {SCHOOL} High School | {CITY}, {STATE}',
    description_template:
      'Browse {COUNT} homes for sale near {SCHOOL} High School in {CITY}, {STATE_FULL}. View photos, prices, and property details on {BRAND}.'
  },
  school_district: {
    title_template: '{COUNT} Homes in the {SCHOOL_DISTRICT} School District',
    description_template:
      'Browse {COUNT} homes for sale in the {SCHOOL_DISTRICT} school district. View photos, prices, and property details on {BRAND}.'
  },
  popular_search: {
    title_template: '{POPULAR_SEARCH}',
    description_template:
      'Browse listings matching {POPULAR_SEARCH}. View photos, prices, and property details on {BRAND}.'
  },
  mls_neighborhood: {
    title_template: '{COUNT} {NEIGHBORHOOD} Homes for Sale, {CITY} FL ({MONTH_YEAR})',
    description_template:
      '{COUNT} homes for sale in {NEIGHBORHOOD}, {CITY}, {STATE}.[ {SOLD_COUNT} sold in the last 12 months at a median {MEDIAN_SOLD_PRICE} ({PRICE_PER_SQFT}/sq ft) after {DAYS_ON_MARKET} days on market.] Schools, recent sales and FAQ.'
  },
  condo_building: {
    title_template: '{BUILDING} Condos for Sale, {CITY} FL ({MONTH_YEAR})',
    description_template:
      '{COUNT} condos for sale at {BUILDING}[, {ADDRESS}], {CITY}, {STATE}.[ {SOLD_COUNT} sold in the last {SALES_WINDOW}, median {MEDIAN_SOLD_PRICE}.] Units, HOA fees, recent sales and building facts, updated daily from the MLS.'
  }
}

// Placeholders that require a live Repliers stats call. If a template contains
// any of these, we trigger the (cached) lookup before resolving.
const LIVE_PLACEHOLDERS = [
  '{COUNT}',
  '{AVG_PRICE}',
  '{MEDIAN_PRICE}',
  '{MIN_PRICE}',
  '{MAX_PRICE}'
]

interface LiveStats {
  count: number
  avg: number
  med: number
  min: number
  max: number
}

interface CacheEntry {
  value: LiveStats
  expiresAt: number
}

// Module-level cache shared across requests in a single process. The TTL is
// short (60s) so admin tweaks show up quickly without hammering Repliers.
const liveStatsCache = new Map<string, CacheEntry>()

// Andy (2026-12-17): Google titles carry no "| The Mandel Team | eXp Realty"
// ({BRAND}); it pushed city titles to 76 characters. Rows still holding an old
// built-in title read as the new one; a title an admin wrote is left alone.
const RETIRED_DEFAULT_TITLES: Record<string, string> = {
  '{COUNT} Homes for Sale in {CITY}, {STATE} ({YEAR}) | {BRAND}': '{COUNT} Homes for Sale in {CITY}, {STATE} ({YEAR})',
  '{SUBTYPE_PLURAL} {INTENT_TITLE} in {MARKET} ({YEAR}) | {BRAND}': '{SUBTYPE_PLURAL} {INTENT_TITLE} in {MARKET} ({YEAR})',
  '{POPULAR_SEARCH} | {BRAND}': '{POPULAR_SEARCH}',
}

// Andy (2026-12-17): city and ZIP descriptions carry the last 12 months of
// sales. Rows still holding the old built-in description read as the new one.
const RETIRED_DEFAULT_DESCRIPTIONS: Record<string, string> = {
  'There are currently {COUNT} homes for sale in {CITY}, {STATE_FULL}. Every MLS listing, updated every 15 minutes.':
    '{COUNT} homes for sale in {CITY}, {STATE}[, median list price {MEDIAN_PRICE}].[ Last 12 months: homes sold at a median {MEDIAN_SOLD_PRICE} after {DAYS_ON_MARKET} days on market.] Updated every 15 minutes.',
  '{COUNT} homes for sale in {CITY}, {STATE_FULL} {ZIP}. Every MLS listing in the {ZIP} zip code, updated every 15 minutes.':
    '{COUNT} homes for sale in {CITY}, {STATE} {ZIP}[, median list price {MEDIAN_PRICE}].[ Last 12 months: homes sold at a median {MEDIAN_SOLD_PRICE} after {DAYS_ON_MARKET} days on market.] Updated every 15 minutes.',
}

function formatRow(row: any): SeoMetaTemplate {
  const title: string = row.titleTemplate ?? row.title_template
  return {
    id: String(row._id ?? row.id),
    page_type: row.pageType ?? row.page_type,
    title_template: RETIRED_DEFAULT_TITLES[title] ?? title,
    description_template: (() => {
      const d: string = row.descriptionTemplate ?? row.description_template
      return RETIRED_DEFAULT_DESCRIPTIONS[d] ?? d
    })(),
    enabled: Boolean(row.enabled),
    updated_at: row.updatedAt ?? row.updated_at,
    updated_by_user_id:
      row.updatedByUserId != null
        ? String(row.updatedByUserId)
        : row.updated_by_user_id != null
          ? String(row.updated_by_user_id)
          : null,
  }
}

/** "December 2026", in Eastern time. */
export function monthYear(d: Date = new Date()): string {
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'America/New_York' })
}

function formatPrice(n: number | null | undefined): string {
  if (!n || !isFinite(n) || n <= 0) return ''
  return '$' + Math.round(n).toLocaleString('en-US')
}

function templateUsesLiveData(...templates: string[]): boolean {
  return templates.some((t) => LIVE_PLACEHOLDERS.some((p) => t.includes(p)))
}

export class SeoMetaTemplatesService {
  constructor(private repliers: RepliersService) {}

  async getAll(): Promise<SeoMetaTemplate[]> {
    const rows = await SeoMetaTemplateModel.find().sort({ pageType: 1 }).lean()
    return rows.map(formatRow)
  }

  async getByPageType(pageType: string): Promise<SeoMetaTemplate | null> {
    const row = await SeoMetaTemplateModel.findOne({ pageType }).lean()
    return row ? formatRow(row) : null
  }

  async upsert(
    pageType: string,
    input: SeoMetaTemplateUpsertInput,
    userId?: number,
  ): Promise<SeoMetaTemplate> {
    if (!SEO_PAGE_TYPES.includes(pageType as SeoPageType)) {
      throw new Error(`Unknown page_type: ${pageType}`)
    }
    const row = await SeoMetaTemplateModel.findOneAndUpdate(
      { pageType },
      {
        pageType,
        titleTemplate: input.titleTemplate,
        descriptionTemplate: input.descriptionTemplate,
        enabled: input.enabled !== false,
        updatedAt: new Date(),
        ...(userId != null ? { updatedByUserId: String(userId) } : {}),
      },
      { upsert: true, new: true },
    ).lean()
    return formatRow(row)
  }

  async resetToDefault(pageType: string): Promise<SeoMetaTemplate> {
    if (!SEO_PAGE_TYPES.includes(pageType as SeoPageType)) {
      throw new Error(`Unknown page_type: ${pageType}`)
    }
    const def = DEFAULTS[pageType as SeoPageType]
    return this.upsert(pageType, {
      titleTemplate: def.title_template,
      descriptionTemplate: def.description_template,
      enabled: true
    })
  }

  /**
   * Replace `{TOKEN}` substrings using the context values. Unknown placeholders
   * are intentionally left in place so admins can see they typed a bad token
   * rather than getting silent empty strings. Empty/undefined context values
   * become empty strings (with light surrounding-whitespace cleanup).
   */
  resolveTemplate(template: string, context: TemplateContext): string {
    if (!template) return ''
    const lookup = context as Record<string, string | undefined>
    // [ ... ] = optional part: dropped when any token inside it has no value,
    // so "[ {SOLD_COUNT} sold.]" disappears on a page with no sales.
    const withOptional = template.replace(/\[([^\[\]]*)\]/g, (_m, inner: string) => {
      const keys = [...inner.matchAll(/\{([A-Z_]+)\}/g)].map((k) => k[1]!)
      return keys.some((k) => !lookup[k]) ? '' : inner
    })
    const result = withOptional.replace(/\{([A-Z_]+)\}/g, (match, key) => {
      const val = lookup[key]
      if (val === undefined) return match
      return val
    })
    // Tidy up double-spaces and orphan punctuation created when a placeholder
    // resolves to an empty string (e.g. "in , FL" → "in FL").
    return result
      .replace(/\s{2,}/g, ' ')
      .replace(/\s+,/g, ',')
      .replace(/,\s*,/g, ',')
      .replace(/\(\s*\)/g, '')
      .replace(/\s+([.,])/g, '$1')
      .trim()
  }

  /**
   * Build a TemplateContext suited to the page type, merging caller-supplied
   * scope (city, subType, etc.) with live stats from Repliers when required.
   * Live stats are looked up via the 60s in-memory cache.
   */
  async buildContext(
    pageType: SeoPageType,
    scope: {
      city?: string
      cityDisplay?: string
      stateAbbr?: string
      stateFull?: string
      county?: string
      neighborhood?: string
      zip?: string
      subTypeSlug?: string
      school?: string
      schoolDistrict?: string
      popularSearch?: string
      companyName?: string
    },
    template?: { title_template: string; description_template: string }
  ): Promise<TemplateContext> {
    const brand = backendTenant.brand
    const ctx: TemplateContext = {
      COMPANY: scope.companyName ?? brand.teamName,
      BROKERAGE: brand.brokerage,
      BRAND: `${brand.teamName} | ${brand.brokerage}`,
      SITE_NAME: brand.siteName,
      STATE: scope.stateAbbr ?? 'FL',
      STATE_FULL: scope.stateFull ?? 'Florida',
      YEAR: String(new Date().getFullYear()),
      MONTH_YEAR: monthYear(),
      INTENT: 'for sale',
      INTENT_TITLE: 'for Sale',
    }
    const cityVal = scope.cityDisplay || scope.city
    if (cityVal) ctx.CITY = cityVal
    if (scope.county) ctx.COUNTY = scope.county
    if (scope.neighborhood) {
      ctx.NEIGHBORHOOD = scope.neighborhood
      ctx.COMMUNITY = scope.neighborhood
    }
    if (scope.zip) ctx.ZIP = scope.zip
    if (scope.subTypeSlug) {
      const subType = getSubTypeBySlug(scope.subTypeSlug)
      if (subType) {
        ctx.SUBTYPE_PLURAL = subType.label
        ctx.SUBTYPE = subType.labelSingular || subType.label.replace(/s$/, '')
        if (scope.subTypeSlug === 'rentals') {
          ctx.INTENT = 'for rent'
          ctx.INTENT_TITLE = 'for Rent'
        }
      } else {
        ctx.SUBTYPE_PLURAL = scope.subTypeSlug
        ctx.SUBTYPE = scope.subTypeSlug
      }
    }
    if (scope.school) ctx.SCHOOL = scope.school
    if (scope.schoolDistrict) ctx.SCHOOL_DISTRICT = scope.schoolDistrict
    if (scope.popularSearch) ctx.POPULAR_SEARCH = scope.popularSearch
    if (pageType === 'property_type') {
      ctx.MARKET = 'South Florida'
    }

    // Only call Repliers when the template actually uses a live placeholder —
    // saves a network round-trip on every neighborhood/school render.
    const needsLive =
      !template ||
      templateUsesLiveData(
        template.title_template,
        template.description_template
      )
    if (needsLive) {
      const stats = await this.getLiveStats(pageType, scope)
      if (stats) {
        if (stats.count > 0) ctx.COUNT = stats.count.toLocaleString('en-US')
        const avg = formatPrice(stats.avg)
        if (avg) ctx.AVG_PRICE = avg
        const med = formatPrice(stats.med)
        if (med) ctx.MEDIAN_PRICE = med
        const min = formatPrice(stats.min)
        if (min) ctx.MIN_PRICE = min
        const max = formatPrice(stats.max)
        if (max) ctx.MAX_PRICE = max
      }
    }

    return ctx
  }

  private cacheKey(
    pageType: SeoPageType,
    scope: {
      city?: string
      zip?: string
      subTypeSlug?: string
      neighborhood?: string
    }
  ): string {
    switch (pageType) {
      case 'city':
        return `city:${scope.city || ''}`
      case 'city_subtype':
        return `city_subtype:${scope.city || ''}:${scope.subTypeSlug || ''}`
      case 'neighborhood':
        return `neighborhood:${scope.city || ''}:${scope.neighborhood || ''}`
      case 'zipcode':
        return `zip:${scope.zip || ''}`
      case 'property_type':
        return `property_type:${scope.subTypeSlug || ''}`
      default:
        return `${pageType}:${scope.city || ''}`
    }
  }

  private async getLiveStats(
    pageType: SeoPageType,
    scope: {
      city?: string
      zip?: string
      subTypeSlug?: string
      neighborhood?: string
    }
  ): Promise<LiveStats | null> {
    const key = this.cacheKey(pageType, scope)
    const now = Date.now()
    const hit = liveStatsCache.get(key)
    if (hit && hit.expiresAt > now) return hit.value

    try {
      const params: Record<string, any> = {
        status: 'A',
        resultsPerPage: 1,
        listings: false,
        statistics:
          'avg-listPrice,med-listPrice,min-listPrice,max-listPrice,cnt-listPrice'
      }
      if (scope.city) params['city'] = scope.city
      if (scope.zip) params['address.zip'] = scope.zip
      if (scope.neighborhood) params['neighborhood'] = scope.neighborhood
      if (scope.subTypeSlug) {
        const subType = getSubTypeBySlug(scope.subTypeSlug)
        if (subType) {
          if (subType.propertyType)
            params['propertyType'] = subType.propertyType
          if (subType.type) params['type'] = subType.type
          if (subType.class) params['class'] = subType.class
        }
      }

      const response: any = await this.repliers.listings.search(params)
      const stats =
        response?.statistics?.listPrice ?? response?.statistics?.soldPrice ?? {}
      const count = Number(response?.count ?? 0)
      const value: LiveStats = {
        count: isFinite(count) ? count : 0,
        avg: Number(stats?.avg ?? 0),
        med: Number(stats?.med ?? 0),
        min: Number(stats?.min ?? 0),
        max: Number(stats?.max ?? 0)
      }
      liveStatsCache.set(key, { value, expiresAt: now + CACHE_TTL_MS })
      return value
    } catch (err) {
      // Repliers down / 5xx — don't poison the cache and don't fail the render.
      console.error('[SeoMetaTemplatesService] getLiveStats failed', err)
      return null
    }
  }

  /**
   * Sample data used by the admin preview pane — gives admins a sense of what
   * the rendered title/description looks like without hitting Repliers.
   */
  async getSampleContextForPageType(
    pageType: SeoPageType
  ): Promise<TemplateContext> {
    const brand = backendTenant.brand
    // Same fixed values buildContext gives real pages, so the preview (and its
    // character count) matches what Google will show.
    const base: TemplateContext = {
      CITY: 'Boca Raton',
      STATE: 'FL',
      STATE_FULL: 'Florida',
      COUNTY: 'Palm Beach',
      COMPANY: brand.teamName,
      BROKERAGE: brand.brokerage,
      BRAND: `${brand.teamName} | ${brand.brokerage}`,
      SITE_NAME: brand.siteName,
      YEAR: String(new Date().getFullYear()),
      MONTH_YEAR: monthYear(),
      INTENT: 'for sale',
      INTENT_TITLE: 'for Sale',
      SOLD_COUNT: '2,410',
      MEDIAN_SOLD_PRICE: '$640,000',
      DAYS_ON_MARKET: '41',
      PRICE_PER_SQFT: '$352'
    }
    switch (pageType) {
      case 'city':
        return {
          ...base,
          COUNT: '1,247',
          AVG_PRICE: '$985,000',
          MEDIAN_PRICE: '$720,000',
          MIN_PRICE: '$185,000',
          MAX_PRICE: '$12,500,000'
        }
      case 'city_subtype':
        return {
          ...base,
          SUBTYPE: 'Condo',
          SUBTYPE_PLURAL: 'Condos',
          COUNT: '524',
          AVG_PRICE: '$640,000',
          MEDIAN_PRICE: '$485,000',
          MIN_PRICE: '$165,000',
          MAX_PRICE: '$4,200,000'
        }
      case 'neighborhood':
        return {
          ...base,
          NEIGHBORHOOD: 'Country Isles',
          COMMUNITY: 'Country Isles',
          COUNT: '38',
          AVG_PRICE: '$875,000'
        }
      case 'zipcode':
        return {
          ...base,
          CITY: 'Boca Raton',
          ZIP: '33433',
          COUNT: '312',
          AVG_PRICE: '$540,000',
          MEDIAN_PRICE: '$465,000'
        }
      case 'property_type': {
        const { CITY: _drop1, ...rest } = base
        return {
          ...rest,
          MARKET: 'South Florida',
          SUBTYPE: 'Condo',
          SUBTYPE_PLURAL: 'Condos',
          COUNT: '4,820',
          AVG_PRICE: '$612,000',
          MEDIAN_PRICE: '$450,000'
        }
      }
      case 'county': {
        const { CITY: _drop2, ...rest } = base
        return {
          ...rest,
          COUNTY: 'Palm Beach',
          COUNT: '8,142',
          AVG_PRICE: '$895,000'
        }
      }
      case 'school_elementary':
        return { ...base, SCHOOL: 'Calusa', COUNT: '24' }
      case 'school_middle':
        return { ...base, SCHOOL: 'Omni', COUNT: '18' }
      case 'school_high':
        return { ...base, SCHOOL: 'Boca Raton', COUNT: '52' }
      case 'school_district': {
        const { CITY: _drop3, ...rest } = base
        return { ...rest, SCHOOL_DISTRICT: 'Palm Beach County', COUNT: '1,930' }
      }
      case 'popular_search':
        return { ...base, POPULAR_SEARCH: 'Waterfront Condos Under $1M' }
      case 'mls_neighborhood':
        return { ...base, NEIGHBORHOOD: 'Sandalfoot Cove', COMMUNITY: 'Sandalfoot Cove', COUNT: '12', SOLD_COUNT: '52', MEDIAN_SOLD_PRICE: '$499,750', DAYS_ON_MARKET: '20', PRICE_PER_SQFT: '$298' }
      case 'condo_building':
        return { ...base, BUILDING: 'Chalfonte', ADDRESS: '500 S Ocean Blvd', COUNT: '9', SOLD_COUNT: '31', MEDIAN_SOLD_PRICE: '$1,150,000', SALES_WINDOW: '2 years' }
      default:
        return base
    }
  }

  async preview(pageType: SeoPageType): Promise<PreviewResult> {
    const template = (await this.getByPageType(pageType)) || {
      title_template: DEFAULTS[pageType].title_template,
      description_template: DEFAULTS[pageType].description_template
    }
    const ctx = await this.getSampleContextForPageType(pageType)
    return {
      title: this.resolveTemplate(template.title_template, ctx),
      description: this.resolveTemplate(template.description_template, ctx),
      context: ctx
    }
  }

  /** Returns the seeded default (for the admin "reset" link or first render). */
  getDefault(
    pageType: SeoPageType
  ): { title_template: string; description_template: string } | null {
    return DEFAULTS[pageType] ?? null
  }
}
