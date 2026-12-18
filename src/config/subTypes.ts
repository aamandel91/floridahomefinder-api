/**
 * Built-in niche (subtype) definitions, mirrored from frontend/src/configs/defaults/page-generation.ts.
 *
 * The backend can't import from the Next.js source tree, so these are maintained
 * in sync manually. Each entry must exactly match the frontend config so that
 * Repliers filter params produce the same counts on both sides.
 *
 * Admins can change or add niches in the admin panel (Niche collection); the
 * live list is services/niches.ts getNiches(), which starts from these.
 */

export interface SubTypeConfig {
  slug: string
  label: string
  filterType: 'residential' | 'condo' | 'rental' | 'land'
  style?: string | string[]
  minPrice?: number
  waterfront?: string
  swimmingPool?: string[]
  search?: string
  minLotSizeSqft?: number
  lastStatus?: string
  /**
   * Extra Repliers query params, sent as-is. Used for exact MLS fields such as
   * `raw.SeniorCommunityYN: 'true'` or `raw.CommunityFeatures: 'contains:Gated'`.
   * An array value repeats the param, which Repliers treats as OR.
   */
  params?: Record<string, string | string[]>
}

/** Home types a "Condos for sale" niche shows when it names none (same as /{city}/condos). */
export const CONDO_NICHE_STYLES = ['Condominium', 'Apartment', 'Stock Cooperative']

/** Every Home type in the niche admin but Condos (FHA / VA Approved). */
export const NON_CONDO_NICHE_STYLES = [
  'Single Family Residence', 'Townhouse', 'Villa', 'Multi Family', 'Duplex', 'Triplex', 'Quadruplex',
]

/**
 * Build Repliers search query params from a subtype config.
 * Mirrors buildSubTypeFilters() in frontend/src/services/pageGeneration.ts.
 *
 * Exception A: never filter condo/residential by MLS class — Florida MLS labels
 * many HOA SFH as class "Condo". Use details.style (+ type=sale) instead.
 */
export function buildSubTypeFilters(
  subType: SubTypeConfig
): Record<string, unknown> {
  const params: Record<string, unknown> = {}

  switch (subType.filterType) {
    case 'rental':
      params.type = 'lease'
      break
    case 'land':
      // MLS property type Land (vacant lots, agriculture). Class "commercial"
      // left out ~92% of land: most lots are filed as residential.
      params.type = 'sale'
      params.propertyType = 'Land'
      break
    default:
      // Sale subtypes — explicit type so lease inventory is never counted.
      params.type = 'sale'
  }

  if (subType.style)
    params.style = Array.isArray(subType.style) ? subType.style : [subType.style]
  // "Condos for sale" means condos: without this it counted houses too.
  else if (subType.filterType === 'condo') params.style = CONDO_NICHE_STYLES
  if (subType.minPrice) params.minPrice = subType.minPrice
  if (subType.waterfront) params.waterfront = subType.waterfront
  if (subType.swimmingPool) params.swimmingPool = subType.swimmingPool
  if (subType.search) params.search = subType.search
  if (subType.minLotSizeSqft) params.minLotSizeSqft = subType.minLotSizeSqft
  if (subType.lastStatus) params.lastStatus = subType.lastStatus
  if (subType.params) Object.assign(params, subType.params)

  return params
}

/**
 * All subtype definitions — kept in sync with the frontend.
 * Pre-calculated counts for each of these are stored in City.subTypeCounts.
 */
export const allSubTypes: SubTypeConfig[] = [
  {
    slug: 'single-family-homes',
    label: 'Single Family Homes',
    filterType: 'residential',
    style: 'Single Family Residence',
  },
  {
    slug: 'condos',
    label: 'Condos',
    filterType: 'condo',
    style: ['Condominium', 'Apartment', 'Stock Cooperative'],
  },
  {
    slug: 'townhomes',
    label: 'Townhomes',
    filterType: 'residential',
    style: 'Townhouse',
  },
  {
    slug: 'multi-family',
    label: 'Multi-Family Homes',
    filterType: 'residential',
    style: ['Multi Family', 'Duplex', 'Triplex', 'Quadruplex'],
  },
  {
    slug: 'luxury',
    label: 'Luxury Homes',
    filterType: 'residential',
    minPrice: 1000000,
  },
  {
    slug: 'waterfront',
    label: 'Waterfront Homes',
    filterType: 'residential',
    waterfront: 'Y',
  },
  // The MLS fields below were checked against live Repliers data (Dec 2026,
  // Boca Raton active sale). swimmingPool=Y matched 0 listings: the MLS stores
  // pool as text, so private pools use the PoolPrivateYN flag.
  {
    slug: 'pool-homes',
    label: 'Pool Homes',
    filterType: 'residential',
    params: { 'raw.PoolPrivateYN': 'true' },
  },
  {
    slug: 'new-construction',
    label: 'New Construction',
    filterType: 'residential',
    params: { 'raw.NewConstructionYN': 'true' },
  },
  {
    slug: '55-plus',
    label: '55+ Homes',
    filterType: 'residential',
    params: { 'raw.SeniorCommunityYN': 'true' },
  },
  {
    slug: 'gated-communities',
    label: 'Gated Homes',
    filterType: 'residential',
    params: { 'raw.CommunityFeatures': 'contains:Gated' },
  },
  {
    slug: 'no-hoa',
    label: 'No HOA Homes',
    filterType: 'residential',
    // Same as More Filters "No HOA": no fee on file and not flagged as having
    // an HOA. AssociationYN=false alone missed board 177, which never sets it.
    params: { maxMaintenanceFee: '0' },
  },
  {
    slug: 'ocean-access',
    label: 'Ocean Access Homes',
    filterType: 'residential',
    params: { 'raw.WaterfrontFeatures': 'contains:Ocean' },
  },
  {
    // No reliable MLS field for country-club homes, so this stays a remarks search.
    slug: 'country-club',
    label: 'Country Club Homes',
    filterType: 'residential',
    search: 'country club',
  },
  {
    slug: 'one-story',
    label: '1 Story Homes',
    filterType: 'residential',
    params: { 'raw.Levels': 'One' },
  },
  {
    slug: 'two-story',
    label: '2 Story Homes',
    filterType: 'residential',
    params: { 'raw.Levels': 'Two' },
  },
  {
    slug: 'foreclosures',
    label: 'Foreclosures & Short Sales',
    filterType: 'residential',
    // Repeated raw values are OR: bank-owned, in foreclosure or short sale.
    params: {
      'raw.SpecialListingConditions': ['contains:RealEstateOwned', 'contains:InForeclosure', 'contains:ShortSale'],
    },
  },
  {
    slug: 'one-acre-plus',
    label: '1+ Acre Properties',
    filterType: 'residential',
    minLotSizeSqft: 43560,
  },
  {
    slug: 'fha-approved',
    label: 'FHA Approved',
    filterType: 'residential',
    // Every home type but condos (Andy, 2026-12-18), financing accepted FHA.
    style: NON_CONDO_NICHE_STYLES,
    params: { 'raw.ListingTerms': 'contains:FHA' },
  },
  {
    slug: 'va-approved',
    label: 'VA Approved',
    filterType: 'residential',
    style: NON_CONDO_NICHE_STYLES,
    params: { 'raw.ListingTerms': 'contains:VaLoan' },
  },
  // Found in listing descriptions (web page-generation.ts has the FAQ copy).
  {
    slug: 'seller-credit',
    label: 'Homes with a Seller Credit',
    filterType: 'residential',
    search: 'seller credit',
  },
  {
    slug: 'rate-buydown',
    label: 'Homes with a Rate Buydown',
    filterType: 'residential',
    search: 'buydown',
  },
  {
    slug: 'builder-incentives',
    label: 'New Homes with Builder Incentives',
    filterType: 'residential',
    search: 'builder incentive',
  },
  {
    slug: 'pet-friendly-condos',
    label: 'Pet Friendly Condos',
    filterType: 'condo',
    params: { 'raw.PetsAllowedYN': 'true' },
  },
  // Repliers AI photo quality scores (1 to 6 per room, labels poor to excellent).
  {
    slug: 'move-in-ready-homes',
    label: 'Move-In Ready Homes',
    filterType: 'residential',
    params: { overallQuality: ['excellent', 'above average'] },
  },
  {
    slug: 'updated-kitchens',
    label: 'Homes with Updated Kitchens',
    filterType: 'residential',
    params: { kitchenQuality: 'excellent' },
  },
  {
    slug: 'fixer-upper-homes',
    label: 'Fixer-Upper Homes',
    filterType: 'residential',
    // Lots score "poor" on photos too: leave land out (Andy, 2026-12-18).
    params: { overallQuality: ['poor', 'below average'], propertyType: 'not:Land' },
  },
  { slug: 'rentals', label: 'Rentals', filterType: 'rental' },
  // Month fields set to Seasonal OR "seasonal" in remarks (Andy, 2026-12-17).
  { slug: 'seasonal-rentals', label: 'Seasonal Rentals', filterType: 'rental', params: { seasonal: 'true' } },
  { slug: 'land', label: 'Lots & Land', filterType: 'land' },
]

/**
 * Share of a city's active sale listings that must have Repliers photo scores
 * before a niche filtered on them is counted (linked, in the sitemap).
 * Mirrors PHOTO_SCORE_MIN_COVERAGE in the frontend page-generation config.
 */
export const PHOTO_SCORE_MIN_COVERAGE = 0.6

const PHOTO_SCORE_PARAMS = [
  'overallQuality',
  'kitchenQuality',
  'bathroomQuality',
  'bedroomQuality',
  'livingRoomQuality',
  'diningRoomQuality',
  'frontOfStructureQuality',
  'backOfStructureQuality',
  'minQuality',
  'maxQuality',
]

/**
 * True when a niche filters on Repliers photo quality scores. Repliers only
 * scores some MLS boards (Miami MLS yes, Beaches MLS no, Dec 2026).
 */
export function usesPhotoScores(subType: SubTypeConfig): boolean {
  return Object.keys(subType.params ?? {}).some((key) => PHOTO_SCORE_PARAMS.includes(key))
}
