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
  | 'mls_neighborhood'
  | 'condo_building'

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
  'popular_search',
  'mls_neighborhood',
  'condo_building'
]

export const ACTIVE_SEO_PAGE_TYPES: SeoPageType[] = [
  'city',
  'city_subtype',
  'neighborhood',
  'zipcode',
  'property_type',
  'mls_neighborhood',
  'condo_building'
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
  /** Month and year, e.g. "December 2026" */
  MONTH_YEAR?: string
  /** Homes sold in the last 12 months (condo buildings: the page's sales window) */
  SOLD_COUNT?: string
  /** Median sale price over the same window */
  MEDIAN_SOLD_PRICE?: string
  /** Median days on market of those sales */
  DAYS_ON_MARKET?: string
  /** Median sale price per square foot */
  PRICE_PER_SQFT?: string
  /** Sales window in words, e.g. "12 months" or "2 years" */
  SALES_WINDOW?: string
  /** Condo building name */
  BUILDING?: string
  /** Condo building street address */
  ADDRESS?: string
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
  'MONTH_YEAR',
  'SOLD_COUNT',
  'MEDIAN_SOLD_PRICE',
  'DAYS_ON_MARKET',
  'PRICE_PER_SQFT',
  'SALES_WINDOW',
  'BUILDING',
  'ADDRESS',
] as const

export interface PreviewResult {
  title: string
  description: string
  context: TemplateContext
}
