export type SeoPageType =
  | 'city'
  | 'city_subtype'
  | 'neighborhood'
  | 'zipcode'
  | 'property_type'
  | 'county'
  | 'school_elementary'
  | 'school_middle'
  | 'school_high'
  | 'school_district'
  | 'popular_search'

export const SEO_PAGE_TYPES: SeoPageType[] = [
  'city',
  'city_subtype',
  'neighborhood',
  'zipcode',
  'property_type',
  'county',
  'school_elementary',
  'school_middle',
  'school_high',
  'school_district',
  'popular_search'
]

export const ACTIVE_SEO_PAGE_TYPES: SeoPageType[] = [
  'city',
  'city_subtype',
  'neighborhood',
  'zipcode',
  'property_type'
]

export interface SeoMetaTemplate {
  id: string
  page_type: SeoPageType
  title_template: string
  description_template: string
  enabled: boolean
  updated_at: Date
  updated_by_user_id: string | null
}

export interface SeoMetaTemplateUpsertInput {
  titleTemplate: string
  descriptionTemplate: string
  enabled?: boolean
}

export interface TemplateContext {
  CITY?: string
  STATE?: string
  STATE_FULL?: string
  COUNTY?: string
  NEIGHBORHOOD?: string
  COMMUNITY?: string
  ZIP?: string
  SUBTYPE?: string
  SUBTYPE_PLURAL?: string
  SCHOOL?: string
  SCHOOL_DISTRICT?: string
  POPULAR_SEARCH?: string
  /** Team name only, e.g. "The Mandel Team" */
  COMPANY?: string
  /** Brokerage only, e.g. "eXp Realty" */
  BROKERAGE?: string
  /** Display brand: "The Mandel Team | eXp Realty" */
  BRAND?: string
  /** Site product name, e.g. "Florida Country Club Homes" */
  SITE_NAME?: string
  /** Market region label, e.g. "South Florida" (property_type pages) */
  MARKET?: string
  /** Lowercase listing intent: "for sale" | "for rent" */
  INTENT?: string
  /** Title-case listing intent: "for Sale" | "for Rent" */
  INTENT_TITLE?: string
  /** Calendar year, e.g. "2026" */
  YEAR?: string
  COUNT?: string
  AVG_PRICE?: string
  MEDIAN_PRICE?: string
  MIN_PRICE?: string
  MAX_PRICE?: string
}

/** Tokens admins can use in title/description templates (`{TOKEN}`). */
export const SEO_META_TOKENS = [
  'CITY',
  'STATE',
  'STATE_FULL',
  'COUNTY',
  'NEIGHBORHOOD',
  'COMMUNITY',
  'ZIP',
  'SUBTYPE',
  'SUBTYPE_PLURAL',
  'SCHOOL',
  'SCHOOL_DISTRICT',
  'POPULAR_SEARCH',
  'COMPANY',
  'BROKERAGE',
  'BRAND',
  'SITE_NAME',
  'MARKET',
  'INTENT',
  'INTENT_TITLE',
  'YEAR',
  'COUNT',
  'AVG_PRICE',
  'MEDIAN_PRICE',
  'MIN_PRICE',
  'MAX_PRICE',
] as const

export interface PreviewResult {
  title: string
  description: string
  context: TemplateContext
}
