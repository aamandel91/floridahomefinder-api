/**
 * Matrix-style ("MLS") search criteria for agent-built saved searches.
 *
 * Stored at SavedSearch.filters.mls. When present, it alone defines the
 * search: filtersToListingsSearchParams sends mlsCriteriaToParams(mls).
 *
 * Field names and tokens are the Beaches MLS raw fields as Repliers returns
 * them (checked live Dec 13 2026). Notes on how Repliers matches them:
 * - contains: is a case-insensitive substring match; repeated values on one
 *   field are OR, and `operator=and:<field>` makes them AND.
 * - notContains: cannot be mixed with contains: on the same field, so each
 *   feature group has one mode: And, Or or Not (like Matrix).
 * - Repeated exact values are OR; `not:` values exclude.
 * - gte: on raw numeric fields returns 0 listings, so minimums use not:
 *   exclusions (the listings service rewrites single gte: values).
 */

import { buildAllowedMap, SOUTH_FL_MAP, type Ring } from '../lib/polygonSearch.js'

export type MatchMode = 'and' | 'or' | 'not'
export type YesNo = 'Y' | 'N'

export const MLS_STATUSES = [
  'Coming Soon',
  'Active',
  'Active Under Contract',
  'Pending',
] as const
export type MlsStatus = (typeof MLS_STATUSES)[number]

export const MLS_PROPERTY_TYPES = [
  { value: 'Residential', label: 'Residential', lease: false },
  { value: 'ResidentialIncome', label: 'Residential Income', lease: false },
  { value: 'ResidentialLease', label: 'Residential Lease', lease: true },
  { value: 'Land', label: 'Land & Docks', lease: false },
  { value: 'CommercialSale', label: 'Commercial Sale', lease: false },
  { value: 'CommercialLease', label: 'Commercial Lease', lease: true },
  { value: 'BusinessOpportunity', label: 'Business Opportunity', lease: false },
] as const

type Option = { value: string; label: string }
const opt = (value: string, label?: string): Option => ({
  value,
  label: label || value.replace(/([a-z])([A-Z0-9])/g, '$1 $2'),
})

export const MLS_SUBTYPES: Option[] = [
  opt('SingleFamilyResidence', 'Single Family'),
  opt('Condominium'),
  opt('Townhouse'),
  opt('Villa'),
  opt('StockCooperative', 'Co-op'),
  opt('Apartment'),
  opt('Efficiency'),
  opt('ManufacturedHome', 'Manufactured Home'),
  opt('MobileHome', 'Mobile Home'),
  opt('Duplex'),
  opt('Triplex'),
  opt('Quadruplex'),
  opt('MultiFamily', 'Multi-Family'),
  opt('UnimprovedLand', 'Unimproved Land'),
  opt('BoatSlip', 'Boat Slip / Dock'),
  opt('DeededParking', 'Deeded Parking'),
  opt('Agriculture'),
  opt('Office'),
  opt('Retail'),
  opt('Industrial'),
  opt('Warehouse'),
  opt('MixedUse', 'Mixed Use'),
  opt('HotelMotel', 'Hotel / Motel'),
  opt('Business'),
  opt('SpecialPurpose', 'Special Purpose'),
]

/** Never offered: these are not homes a buyer can own outright. */
const EXCLUDED_SUBTYPES = ['Timeshare', 'CoOwnership']

/** Feature groups: Matrix label, Repliers raw field, MLS tokens. */
export const MLS_FEATURE_GROUPS = {
  waterfrontFeatures: {
    label: 'Waterfront Features',
    field: 'raw.WaterfrontFeatures',
    options: [
      opt('OceanFront', 'Ocean Front'),
      opt('OceanAccess', 'Ocean Access'),
      opt('IntracoastalAccess', 'Intracoastal Access'),
      opt('Bayfront'),
      opt('CanalFront', 'Canal Front'),
      opt('CanalAccess', 'Canal Access'),
      opt('NoFixedBridges', 'No Fixed Bridges'),
      opt('FixedBridge', 'Fixed Bridge'),
      opt('NavigableWater', 'Navigable Water'),
      opt('Seawall'),
      opt('LakeFront', 'Lake Front'),
      opt('LakePrivileges', 'Lake Privileges'),
      opt('RiverFront', 'River Front'),
      opt('RiverAccess', 'River Access'),
      opt('Lagoon'),
      opt('Pond'),
      opt('Creek'),
      opt('BeachAccess', 'Beach Access'),
      opt('DeededAccess', 'Deeded Access'),
      opt('ShorelineSand', 'Sandy Shoreline'),
    ],
  },
  unitDescription: {
    label: 'Unit Description',
    field: 'raw.CustomProperty_UnitLocation',
    options: [
      opt('Corner Unit', 'Corner/End Unit'),
      opt('Penthouse'),
      opt('High Rise'),
      opt('Garden Apartment'),
      opt('Exterior Cat Walk', 'Exterior Catwalk'),
      opt('Interior Hall', 'Interior Hallway'),
      opt('Lobby'),
      opt('Patio/Cluster'),
      opt('Split Level'),
      opt('Tri Level'),
      opt('Coach Home'),
      opt('Twin Home'),
      opt('Zero Lot Line'),
      opt('On Golf Course'),
      opt('East Of Us1', 'East of US1'),
      opt('West Of Us1', 'West of US1'),
      opt('Substantially Remodeled'),
    ],
  },
  associationAmenities: {
    label: 'Association Amenities',
    field: 'raw.AssociationAmenities',
    options: [
      opt('Pool'),
      opt('IndoorPool', 'Pool - Indoor'),
      opt('Clubhouse'),
      opt('FitnessCenter', 'Fitness Center'),
      opt('GolfCourse', 'Golf Course'),
      opt('PuttingGreens', 'Putting Green'),
      opt('TennisCourts', 'Tennis Court(s)'),
      opt('Pickleball', 'Pickleball Court(s)'),
      opt('BasketballCourt', 'Basketball Court'),
      opt('BocceCourt', 'Bocce Ball'),
      opt('ShuffleboardCourt', 'Shuffleboard Court'),
      opt('Gated'),
      opt('Security'),
      opt('Elevators', 'Elevator(s)'),
      opt('BoatDock', 'Boat Dock'),
      opt('Boating'),
      opt('BeachAccess', 'Beach Access'),
      opt('BeachRights', 'Beach Rights'),
      opt('Cabana'),
      opt('SpaHotTub', 'Spa/Hot Tub'),
      opt('Sauna'),
      opt('Restaurant', 'Cafe/Restaurant'),
      opt('BilliardRoom', 'Billiard Room'),
      opt('BusinessCenter', 'Business Center'),
      opt('Library'),
      opt('HobbyRoom', 'Hobby Room'),
      opt('RecreationFacilities', 'Recreation Facilities'),
      opt('Playground'),
      opt('DogPark', 'Dog Park'),
      opt('Park'),
      opt('Trails', 'Trails/Paths'),
      opt('Sidewalks'),
      opt('PicnicArea', 'Picnic Area'),
      opt('Barbecue'),
      opt('BikeStorage', 'Bike Storage'),
      opt('Storage'),
      opt('Laundry'),
      opt('Parking'),
      opt('Management'),
      opt('MaintenanceGrounds', 'Maintained Grounds'),
    ],
  },
  communityFeatures: {
    label: 'Community Features',
    field: 'raw.CommunityFeatures',
    options: [
      opt('Gated'),
      opt('GolfCourseCommunity', 'Golf Course Community'),
      opt('ClubMembershipAvailable', 'Club Membership Available'),
      opt('Clubhouse'),
      opt('Fitness'),
      opt('Pool'),
      opt('TennisCourts', 'Tennis Courts'),
      opt('BoatFacilities', 'Boat Facilities'),
      opt('Marina'),
      opt('Beach'),
      opt('EquestrianFacilities', 'Equestrian'),
      opt('HomeownersAssociation', 'Homeowners Association'),
      opt('MaintainedCommunity', 'Maintained Community'),
      opt('PropertyManagerOnSite', 'Manager On Site'),
      opt('RecreationArea', 'Recreation Area'),
      opt('Park'),
      opt('Sidewalks'),
      opt('StreetLights', 'Street Lights'),
      opt('BarLounge', 'Bar/Lounge'),
      opt('NearSchools', 'Near Schools'),
      opt('Shopping'),
    ],
  },
  exteriorFeatures: {
    label: 'Exterior Features',
    field: 'raw.ExteriorFeatures',
    options: [
      opt('Balcony'),
      opt('OutdoorLivingArea', 'Outdoor Living Area'),
      opt('Patio'),
      opt('Porch'),
      opt('EnclosedPorch', 'Enclosed Porch'),
      opt('Courtyard'),
      opt('Deck'),
      opt('Fence'),
      opt('Garden'),
      opt('Barbecue'),
      opt('BuiltInBarbecue', 'Built-in Barbecue'),
      opt('OutdoorKitchen', 'Outdoor Kitchen / Summer Kitchen'),
      opt('OutdoorShower', 'Outdoor Shower'),
      opt('Lighting', 'Custom Lighting'),
      opt('Awnings', 'Awning(s)'),
      opt('SecurityHighImpactDoors', 'High Impact Doors'),
      opt('StormSecurityShutters', 'Storm Shutters'),
      opt('RoomForPool', 'Room for Pool'),
      opt('TennisCourts', 'Tennis Court(s)'),
      opt('Storage'),
      opt('FruitTrees', 'Fruit Tree(s)'),
    ],
  },
  interiorFeatures: {
    label: 'Interior Features',
    field: 'raw.InteriorFeatures',
    options: [
      opt('BedroomOnMainLevel', 'Bedroom on Main Level'),
      opt('MainLevelPrimary', 'Primary on Main Level'),
      opt('UpperLevelPrimary', 'Primary Upstairs'),
      opt('SplitBedrooms', 'Split Bedrooms'),
      opt('StackedBedrooms', 'Stacked Bedrooms'),
      opt('WalkInClosets', 'Walk-In Closet(s)'),
      opt('ClosetCabinetry', 'Closet Cabinetry'),
      opt('Elevator'),
      opt('Bar', 'Bar / Wet Bar'),
      opt('KitchenIsland', 'Kitchen Island'),
      opt('Pantry'),
      opt('BreakfastArea', 'Breakfast Area'),
      opt('SeparateFormalDiningRoom', 'Formal Dining Room'),
      opt('EntranceFoyer', 'Entrance Foyer'),
      opt('VaultedCeilings', 'Vaulted Ceiling(s)'),
      opt('CathedralCeilings', 'Cathedral Ceiling(s)'),
      opt('HighCeilings', 'High Ceilings'),
      opt('BuiltInFeatures', 'Built-in Features'),
      opt('DualSinks', 'Dual Sinks'),
      opt('SeparateShower', 'Separate Shower'),
      opt('SoakingTub', 'Soaking Tub'),
      opt('Bathtub', 'Bathtub / Roman Tub'),
      opt('MultipleEnSuiteBathrooms', 'Multiple En-Suites'),
      opt('SittingAreaInPrimary', 'Sitting Area in Primary'),
      opt('FirstFloorEntry', 'First Floor Entry'),
      opt('Attic', 'Attic / Pull Down Stairs'),
    ],
  },
  lotFeatures: {
    label: 'Lot Features',
    field: 'raw.LotFeatures',
    options: [
      opt('CornerLot', 'Corner Lot'),
      opt('CulDeSac', 'Cul-De-Sac'),
      opt('InteriorLot', 'Interior Lot'),
      opt('OnGolfCourse', 'On Golf Course'),
      opt('OversizedLot', 'Oversized Lot'),
      opt('ZeroLotLine', 'Zero Lot Line'),
      opt('FruitTrees', 'Fruit Tree(s)'),
      opt('ManyTrees', 'Many Trees'),
      opt('Landscaped'),
      opt('SprinklersAutomatic', 'Automatic Sprinklers'),
      opt('FloodZone', 'Flood Zone'),
      opt('LessThanQuarterAcre', 'Under 1/4 Acre'),
      opt('QuarterToHalfAcreLot', '1/4 to 1/2 Acre'),
      opt('LessThanOneAcre', '1/2 to 1 Acre'),
      opt('OneToTwoAcres', '1 to 2 Acres'),
      opt('TwoToThreeAcres', '2 to 3 Acres'),
      opt('FiveToTenAcres', '5 to 10 Acres'),
      opt('CityLot', 'City Lot'),
      opt('RuralLot', 'Rural Lot'),
      opt('Cleared'),
    ],
  },
  stormProtection: {
    label: 'Storm Protection',
    field: 'raw.CustomProperty_StormProtection',
    options: [
      opt('ImpactGlass', 'Impact Glass (any)'),
      opt('CompleteImpactGlass', 'Complete Impact Glass'),
      opt('PartialImpactGlass', 'Partial Impact Glass'),
      opt('ImpactResistantDoors', 'Impact Doors'),
      opt('AccordionShutters', 'Accordion Shutters'),
      opt('PanelShutters', 'Panel Shutters'),
      opt('RollDownShutters', 'Roll-Down Shutters'),
      opt('ElectricShutters', 'Electric Power Shutters'),
      opt('WholeHousePermanentGenerator', 'Whole-House Generator'),
      opt('PartialPermanentGenerator', 'Partial Permanent Generator'),
      opt('GeneratorHookup', 'Generator Hookup'),
      opt('CurrentOwnerWindMitigationCertificate', 'Wind Mitigation Cert'),
      opt('SafeRoom', 'Safe Room'),
    ],
  },
  view: {
    label: 'View',
    field: 'raw.View',
    options: [
      opt('Ocean'),
      // The MLS spells it "Intercoastal".
      opt('Intercoastal', 'Intracoastal'),
      opt('Bay'),
      opt('Canal'),
      opt('Lake'),
      opt('Pond'),
      opt('River'),
      opt('Lagoon'),
      opt('Marina'),
      opt('Beach'),
      opt('Water'),
      opt('GolfCourse', 'Golf Course'),
      opt('Garden'),
      opt('Pool'),
      opt('Preserve'),
      opt('City'),
      opt('Skyline'),
      opt('TennisCourt', 'Tennis'),
    ],
  },
  poolFeatures: {
    label: 'Pool Features',
    field: 'raw.PoolFeatures',
    options: [
      opt('Heated'),
      opt('InGround', 'In Ground'),
      opt('SaltWater', 'Salt Water'),
      opt('ScreenEnclosure', 'Screen Enclosure'),
      opt('PoolSpaCombo', 'Pool/Spa Combo'),
      opt('OutsideBathAccess', 'Pool Bathroom'),
      opt('Association', 'Association Pool'),
      opt('Community', 'Community Pool'),
    ],
  },
  parkingFeatures: {
    label: 'Parking',
    field: 'raw.ParkingFeatures',
    options: [
      opt('Garage'),
      opt('Attached', 'Attached'),
      opt('Detached', 'Detached'),
      opt('Carport'),
      opt('Covered'),
      opt('Assigned'),
      opt('Guest'),
      opt('Valet'),
      opt('CircularDriveway', 'Circular Driveway'),
      opt('GarageDoorOpener', 'Garage Door Opener'),
      opt('TwoOrMoreSpaces', '2+ Spaces'),
    ],
  },
  appliances: {
    label: 'Appliances',
    field: 'raw.Appliances',
    options: [
      opt('GasRange', 'Range - Gas'),
      opt('ElectricRange', 'Range - Electric'),
      opt('BuiltInOven', 'Built-in Oven'),
      opt('SelfCleaningOven', 'Self-Cleaning Oven'),
      opt('Dishwasher'),
      opt('Disposal'),
      opt('Microwave'),
      opt('Refrigerator'),
      opt('IceMaker', 'Ice Maker'),
      opt('Washer'),
      opt('Dryer'),
      opt('ElectricWaterHeater', 'Water Heater - Electric'),
    ],
  },
  petsAllowed: {
    label: 'Pets Allowed Details',
    field: 'raw.PetsAllowed',
    options: [
      opt('NoPetRestrictions', 'No Restrictions'),
      opt('DogsOk', 'Dogs OK'),
      opt('CatsOk', 'Cats OK'),
      opt('SizeLimit', 'Size Limit'),
      opt('NumberLimit', 'Number Limit'),
      opt('BreedRestrictions', 'Breed Restrictions'),
      opt('Conditional'),
      opt('PetFee', 'Pet Fee'),
      opt('Call'),
    ],
  },
  restrictions: {
    label: 'Restrictions & Leasing',
    field: 'raw.CustomProperty_Restrictions',
    options: [
      opt('NoRestrictions', 'No Restrictions'),
      opt('BuyerApprovalRequired', 'Buyer Approval Required'),
      opt('AssociationApprovalRequired', 'Association Approval Required'),
      opt('OkToLease', 'Okay to Lease'),
      opt('OkayToLease1stYear', 'Okay to Lease 1st Year'),
      opt('NoLease1stYearOwned', 'Leasing Prohibited 1st Year'),
      opt('NoLease2ndYearOwned', 'Leasing Prohibited 1st 2 Years'),
      opt('NoLease', 'Leasing Prohibited'),
      opt('RentalRestriction', 'Rental Restrictions'),
      opt('DailyRentalsAllowed', 'Short Term Rentals Allowed'),
      opt('CorporateBuyerOk', 'Corporate Buyer OK'),
      opt('NoCommercialVehicles', 'No Commercial Vehicles'),
      opt('NoBoats', 'No Boats'),
      opt('NoRv', 'No RV'),
      opt('NoTruck', 'No Truck'),
      opt('NoTrailerParking', 'No Trailer'),
      opt('NoMotorcycles', 'No Motorcycle'),
      opt('LimitedNumberVehicles', 'Limited # Vehicles'),
      opt('NoSmoking', 'No Smoking'),
      opt('ExteriorAlterations', 'No Exterior Alterations'),
    ],
  },
  listingTerms: {
    label: 'Terms / Financing',
    field: 'raw.ListingTerms',
    options: [
      opt('Cash'),
      opt('Conventional'),
      opt('FHA'),
      opt('VaLoan', 'VA'),
      opt('UsdaLoan', 'USDA'),
      opt('Assumable'),
      opt('OwnerMayCarry', 'Owner May Carry'),
      opt('OwnerWillCarry', 'Owner Will Carry'),
      opt('Exchange1031', '1031 Exchange'),
      opt('LeaseOption', 'Lease Option'),
      opt('LeasePurchase', 'Lease Purchase'),
      opt('Cryptocurrency'),
    ],
  },
  specialConditions: {
    label: 'Special Conditions',
    field: 'raw.SpecialListingConditions',
    options: [
      opt('Standard'),
      opt('ListedAsIs', 'As Is'),
      opt('ShortSale', 'Short Sale'),
      opt('RealEstateOwned', 'Bank Owned (REO)'),
      opt('InForeclosure', 'In Foreclosure'),
      opt('Auction'),
      opt('ProbateListing', 'Probate'),
      opt('CorporateListing', 'Corporate Listing'),
      opt('BuildToSuit', 'Build to Suit'),
    ],
  },
} as const satisfies Record<string, { label: string; field: string; options: Option[] }>

export type FeatureGroupKey = keyof typeof MLS_FEATURE_GROUPS

/** Yes/No MLS flags (Matrix radio buttons). */
export const MLS_FLAGS = {
  waterfront: { label: 'Waterfront', field: 'raw.WaterfrontYN', yes: 'true', no: 'false' },
  privatePool: { label: 'Private Pool', field: 'raw.PoolPrivateYN', yes: 'true', no: 'false' },
  membership: {
    label: 'Membership Fee Required',
    field: 'raw.CustomProperty_MembershipRequiredYN',
    yes: 'True',
    no: 'False',
  },
  senior: { label: '55+ Community', field: 'raw.SeniorCommunityYN', yes: 'true', no: 'false' },
  petsAllowed: { label: 'Pets Allowed', field: 'raw.PetsAllowedYN', yes: 'true', no: 'false' },
  newConstruction: { label: 'New Construction', field: 'raw.NewConstructionYN', yes: 'true', no: 'false' },
  hoa: { label: 'HOA / Association', field: 'raw.AssociationYN', yes: 'true', no: 'false' },
} as const

export type FlagKey = keyof typeof MLS_FLAGS

export const MLS_FURNISHED = ['Furnished', 'Unfurnished', 'Partially', 'Negotiable'] as const

/** Repliers AI photo quality params, in the Repliers portal's order. */
export const MLS_QUALITY_KEYS = [
  { key: 'overallQuality', label: 'Overall' },
  { key: 'kitchenQuality', label: 'Kitchen' },
  { key: 'bathroomQuality', label: 'Bathroom' },
  { key: 'bedroomQuality', label: 'Bedroom' },
  { key: 'livingRoomQuality', label: 'Living Room' },
  { key: 'diningRoomQuality', label: 'Dining Room' },
  { key: 'frontOfStructureQuality', label: 'Front Of Home' },
] as const
export const MLS_QUALITY_VALUES = [
  { value: 'excellent', label: 'Excellent' },
  { value: 'above average', label: 'Good' },
  { value: 'average', label: 'Average' },
  { value: 'below average', label: 'Fair' },
  { value: 'poor', label: 'Poor' },
] as const
type QualityKey = (typeof MLS_QUALITY_KEYS)[number]['key']
type QualityValue = (typeof MLS_QUALITY_VALUES)[number]['value']

/** A quality filter value (string or list) cleaned to known values. */
export function cleanQualityValues(value: unknown): QualityValue[] {
  const list = Array.isArray(value) ? value : value == null ? [] : [value]
  const allowed = new Set<string>(MLS_QUALITY_VALUES.map((v) => v.value))
  return [...new Set(list.map(String))].filter((v): v is QualityValue => allowed.has(v))
}

export type Range = { min?: number; max?: number }

export type FeatureSelection = { values: string[]; mode: MatchMode }

/** A map area drawn on the agent screen (same shape as site saved search zones). */
export type MapArea = { type: 'include' | 'exclude'; coords: [number, number][]; name?: string }

export type MlsCriteria = {
  statuses?: MlsStatus[]
  propertyType?: string
  subTypes?: string[]
  subTypeMode?: 'or' | 'not'
  // Location
  cities?: string[]
  counties?: string[]
  zips?: string[]
  /** Leave these out of the search (only used when no include list of the same kind). */
  excludeCities?: string[]
  excludeZips?: string[]
  mlsAreas?: string[]
  subdivisions?: string[]
  /** Drawn, radius, travel-time or place-outline areas: includes minus excludes. */
  areas?: MapArea[]
  streetNumber?: string
  streetName?: string
  parcelNumber?: string
  mlsNumbers?: string[]
  // Property details
  price?: Range
  beds?: Range
  fullBaths?: Range
  halfBaths?: Range
  garageSpaces?: Range
  parkingSpaces?: Range
  sqft?: Range
  lotAcres?: Range
  yearBuilt?: Range
  stories?: Range
  unitFloor?: Range
  hoaFee?: Range
  taxes?: Range
  listOfficeId?: string
  listOfficeName?: string
  // Yes/No
  flags?: Partial<Record<FlagKey, YesNo>>
  furnished?: string[]
  // Feature groups
  features?: Partial<Record<FeatureGroupKey, FeatureSelection>>
  // Public remarks keywords
  keywords?: string
  // Repliers AI photo quality: param → qualitative values (OR'd)
  quality?: Partial<Record<QualityKey, QualityValue[]>>
}

// ---------------------------------------------------------------------------
// Sanitizing (input comes from the agent's browser)
// ---------------------------------------------------------------------------

/** Free text: letters, digits and common punctuation; no Repliers operator prefixes. */
function cleanText(value: unknown, max = 80): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  const s = String(value)
    .replace(/[^\p{L}\p{N} .,'&/()#-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
  return s || undefined
}

function cleanList(value: unknown, max = 25, len = 80): string[] | undefined {
  const raw = Array.isArray(value) ? value : value == null || value === '' ? [] : [value]
  const out = [...new Set(raw.map((v) => cleanText(v, len)).filter((v): v is string => Boolean(v)))]
  return out.length ? out.slice(0, max) : undefined
}

function cleanNumber(value: unknown): number | undefined {
  const n = typeof value === 'string' ? Number(value.replace(/[$,\s]/g, '')) : Number(value)
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

function cleanRange(value: unknown): Range | undefined {
  if (!value || typeof value !== 'object') return undefined
  const v = value as Record<string, unknown>
  let min = cleanNumber(v['min'])
  let max = cleanNumber(v['max'])
  if (min === 0) min = undefined
  if (max === 0) max = undefined
  if (min != null && max != null && min > max) [min, max] = [max, min]
  if (min == null && max == null) return undefined
  return { ...(min != null ? { min } : {}), ...(max != null ? { max } : {}) }
}

const MAX_MAP_AREAS = 20
const MAX_AREA_POINTS = 500

function cleanMapAreas(value: unknown): MapArea[] {
  if (!Array.isArray(value)) return []
  const out: MapArea[] = []
  for (const item of value.slice(0, MAX_MAP_AREAS)) {
    if (!item || typeof item !== 'object') continue
    const v = item as Record<string, unknown>
    const coords = (Array.isArray(v['coords']) ? v['coords'] : [])
      .slice(0, MAX_AREA_POINTS)
      .filter(
        (pt): pt is [number, number] =>
          Array.isArray(pt) &&
          pt.length >= 2 &&
          Number.isFinite(pt[0]) &&
          Number.isFinite(pt[1]) &&
          Math.abs(pt[0] as number) <= 180 &&
          Math.abs(pt[1] as number) <= 90,
      )
      .map((pt) => [Number(pt[0]), Number(pt[1])] as [number, number])
    if (coords.length < 3) continue
    const name = cleanText(v['name'], 60)
    out.push({ type: v['type'] === 'exclude' ? 'exclude' : 'include', coords, ...(name ? { name } : {}) })
  }
  return out
}

function pick<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return allowed.find((a) => a === value)
}

/** Keep only known fields and values; drop empty parts. */
export function sanitizeMlsCriteria(input: unknown): MlsCriteria {
  const src = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const c: MlsCriteria = {}

  const statuses = (Array.isArray(src['statuses']) ? src['statuses'] : [])
    .map((s) => pick(s, MLS_STATUSES))
    .filter((s): s is MlsStatus => Boolean(s))
  if (statuses.length) c.statuses = [...new Set(statuses)]

  const type = MLS_PROPERTY_TYPES.find((t) => t.value === src['propertyType'])
  if (type) c.propertyType = type.value

  const subValues = new Set(MLS_SUBTYPES.map((s) => s.value))
  const subTypes = (Array.isArray(src['subTypes']) ? src['subTypes'] : []).filter(
    (s): s is string => typeof s === 'string' && subValues.has(s),
  )
  if (subTypes.length) {
    c.subTypes = [...new Set(subTypes)]
    c.subTypeMode = src['subTypeMode'] === 'not' ? 'not' : 'or'
  }

  for (const key of ['cities', 'counties', 'subdivisions', 'excludeCities'] as const) {
    const list = cleanList(src[key])
    if (list) c[key] = list
  }
  const zips = cleanList(src['zips'], 40, 10)?.filter((z) => /^\d{5}$/.test(z))
  if (zips?.length) c.zips = zips
  const excludeZips = cleanList(src['excludeZips'], 40, 10)?.filter((z) => /^\d{5}$/.test(z))
  if (excludeZips?.length) c.excludeZips = excludeZips
  const mapAreas = cleanMapAreas(src['areas'])
  if (mapAreas.length) c.areas = mapAreas
  const areas = cleanList(src['mlsAreas'], 60, 10)?.filter((a) => /^\d{4}$/.test(a))
  if (areas?.length) c.mlsAreas = areas
  const mlsNumbers = cleanList(src['mlsNumbers'], 100, 20)?.filter((m) => /^[A-Za-z0-9]{5,20}$/.test(m))
  if (mlsNumbers?.length) c.mlsNumbers = mlsNumbers

  for (const key of ['streetNumber', 'streetName', 'parcelNumber', 'listOfficeId', 'listOfficeName'] as const) {
    const text = cleanText(src[key], 60)
    if (text) c[key] = text
  }
  const keywords = cleanText(src['keywords'], 120)
  if (keywords) c.keywords = keywords

  for (const key of [
    'price',
    'beds',
    'fullBaths',
    'halfBaths',
    'garageSpaces',
    'parkingSpaces',
    'sqft',
    'lotAcres',
    'yearBuilt',
    'stories',
    'unitFloor',
    'hoaFee',
    'taxes',
  ] as const) {
    const range = cleanRange(src[key])
    if (range) c[key] = range
  }

  const flagsIn = (src['flags'] && typeof src['flags'] === 'object' ? src['flags'] : {}) as Record<string, unknown>
  const flags: Partial<Record<FlagKey, YesNo>> = {}
  for (const key of Object.keys(MLS_FLAGS) as FlagKey[]) {
    const v = flagsIn[key]
    if (v === 'Y' || v === 'N') flags[key] = v
  }
  if (Object.keys(flags).length) c.flags = flags

  const furnished = (Array.isArray(src['furnished']) ? src['furnished'] : [])
    .map((f) => pick(f, MLS_FURNISHED))
    .filter((f): f is (typeof MLS_FURNISHED)[number] => Boolean(f))
  if (furnished.length) c.furnished = [...new Set(furnished)]

  const featuresIn = (src['features'] && typeof src['features'] === 'object' ? src['features'] : {}) as Record<
    string,
    unknown
  >
  const features: Partial<Record<FeatureGroupKey, FeatureSelection>> = {}
  for (const key of Object.keys(MLS_FEATURE_GROUPS) as FeatureGroupKey[]) {
    const sel = featuresIn[key] as { values?: unknown; mode?: unknown } | undefined
    if (!sel || !Array.isArray(sel.values)) continue
    const allowed = new Set<string>(MLS_FEATURE_GROUPS[key].options.map((o) => o.value))
    const values = [...new Set(sel.values.filter((v): v is string => typeof v === 'string' && allowed.has(v)))]
    if (!values.length) continue
    const mode = sel.mode === 'or' || sel.mode === 'not' ? sel.mode : 'and'
    features[key] = { values, mode }
  }
  if (Object.keys(features).length) c.features = features

  const qualityIn = (src['quality'] && typeof src['quality'] === 'object' ? src['quality'] : {}) as Record<
    string,
    unknown
  >
  const quality: Partial<Record<QualityKey, QualityValue[]>> = {}
  for (const { key } of MLS_QUALITY_KEYS) {
    const values = cleanQualityValues(qualityIn[key])
    if (values.length) quality[key] = values
  }
  if (Object.keys(quality).length) c.quality = quality

  return c
}

// ---------------------------------------------------------------------------
// Criteria → Repliers listings params
// ---------------------------------------------------------------------------

/** "At least N" on a raw numeric field: exclude 0..N-1 and empty. */
function atLeast(min: number, cap: number): string[] {
  const n = Math.round(min)
  const out = ['not:0']
  for (let i = 1; i < Math.min(n, cap); i++) out.push(`not:${i}`)
  out.push('not:null')
  return out
}

/** Exact values for a whole-number range on a raw field (max is required). */
function between(min: number | undefined, max: number): string[] {
  const lo = Math.max(1, Math.round(min ?? 1))
  const hi = Math.round(max)
  const out: string[] = []
  for (let i = lo; i <= hi; i++) out.push(String(i))
  return out
}

function rawWholeNumberRange(range: Range | undefined, cap: number): string[] | undefined {
  if (!range) return undefined
  if (range.max != null) return between(range.min, Math.min(range.max, cap))
  if (range.min != null && range.min >= 1) return atLeast(range.min, cap)
  return undefined
}

export function isLeaseCriteria(c: MlsCriteria): boolean {
  return Boolean(MLS_PROPERTY_TYPES.find((t) => t.value === c.propertyType)?.lease)
}

export function mlsCriteriaToParams(input: MlsCriteria): Record<string, unknown> {
  const c = sanitizeMlsCriteria(input)
  const p: Record<string, unknown> = {}
  const operators: string[] = []

  p['type'] = [isLeaseCriteria(c) ? 'lease' : 'sale']
  // Matrix default for a new search is Active (+ Coming Soon).
  p['standardStatus'] = c.statuses?.length ? c.statuses : ['Active', 'Coming Soon']
  if (c.propertyType) p['raw.PropertyType'] = c.propertyType

  if (c.subTypes?.length && c.subTypeMode !== 'not') {
    p['raw.PropertySubType'] = c.subTypes
  } else {
    const excluded = [...(c.subTypes || []), ...EXCLUDED_SUBTYPES]
    p['raw.PropertySubType'] = [...new Set(excluded)].map((s) => `not:${s}`)
  }

  const geo = (include?: string[], exclude?: string[]) => {
    if (include?.length) {
      const kept = include.filter((v) => !exclude?.includes(v))
      return kept.length ? kept : include
    }
    return exclude?.length ? exclude.map((v) => `not:${v}`) : undefined
  }
  const city = geo(c.cities, c.excludeCities)
  if (city) p['city'] = city
  if (c.counties) p['area'] = c.counties
  const zip = geo(c.zips, c.excludeZips)
  if (zip) p['zip'] = zip
  if (c.areas) {
    const includes = c.areas.filter((a) => a.type === 'include').map((a) => a.coords as Ring)
    const excludes = c.areas.filter((a) => a.type === 'exclude').map((a) => a.coords as Ring)
    const map = buildAllowedMap(includes.length ? JSON.stringify(includes) : null, excludes, SOUTH_FL_MAP)
    // Exclusions cover every include area: no MLS number looks like this, so nothing matches.
    if (map) p['map'] = map
    else p['mlsNumber'] = ['NO-AREA-LEFT']
  }
  if (c.mlsAreas) p['raw.MLSAreaMajor'] = c.mlsAreas
  if (c.subdivisions) p['raw.SubdivisionName'] = c.subdivisions.map((s) => `contains:${s}`)
  if (c.streetNumber) p['streetNumber'] = c.streetNumber
  if (c.streetName) p['streetName'] = c.streetName
  if (c.parcelNumber) p['raw.ParcelNumber'] = `contains:${c.parcelNumber.replace(/[^0-9A-Za-z]/g, '')}`
  if (c.mlsNumbers && !p['mlsNumber']) p['mlsNumber'] = c.mlsNumbers
  if (c.listOfficeId) p['raw.ListOfficeMlsId'] = c.listOfficeId
  if (c.listOfficeName) p['raw.ListOfficeName'] = `contains:${c.listOfficeName}`

  const setRange = (range: Range | undefined, minKey: string, maxKey?: string, scale = 1) => {
    if (!range) return
    if (range.min != null) p[minKey] = Math.round(range.min * scale)
    if (range.max != null && maxKey) p[maxKey] = Math.round(range.max * scale)
  }
  setRange(c.price, 'minPrice', 'maxPrice')
  setRange(c.beds, 'minBeds', 'maxBeds')
  // The listings service turns minBaths into a FULL-bath minimum.
  setRange(c.fullBaths, 'minBaths')
  setRange(c.halfBaths, 'minBathroomsHalf')
  setRange(c.garageSpaces, 'minGarageSpaces')
  setRange(c.parkingSpaces, 'minParkingSpaces')
  setRange(c.sqft, 'minSqft', 'maxSqft')
  setRange(c.lotAcres, 'minLotSizeSqft', 'maxLotSizeSqft', 43_560)
  setRange(c.yearBuilt, 'minYearBuilt', 'maxYearBuilt')
  if (c.hoaFee?.max != null) p['maxMaintenanceFee'] = Math.round(c.hoaFee.max)
  if (c.taxes?.max != null) p['maxTaxes'] = Math.round(c.taxes.max)
  const stories = rawWholeNumberRange(c.stories, 20)
  if (stories) p['raw.StoriesTotal'] = stories
  const floor = rawWholeNumberRange(c.unitFloor, 80)
  if (floor) p['raw.EntryLevel'] = floor

  for (const [key, value] of Object.entries(c.flags || {}) as [FlagKey, YesNo][]) {
    const flag = MLS_FLAGS[key]
    p[flag.field] = value === 'Y' ? flag.yes : flag.no
  }
  if (c.furnished?.length) p['raw.Furnished'] = c.furnished

  for (const [key, sel] of Object.entries(c.features || {}) as [FeatureGroupKey, FeatureSelection][]) {
    const field = MLS_FEATURE_GROUPS[key].field
    if (sel.mode === 'not') {
      p[field] = sel.values.map((v) => `notContains:${v}`)
      if (sel.values.length > 1) operators.push(`and:${field}`)
    } else {
      p[field] = sel.values.map((v) => `contains:${v}`)
      if (sel.mode === 'and' && sel.values.length > 1) operators.push(`and:${field}`)
    }
  }

  if (c.keywords) {
    p['search'] = c.keywords
    p['searchFields'] = 'description'
  }
  for (const [key, values] of Object.entries(c.quality || {})) {
    if (values?.length) p[key] = values
  }
  if (operators.length) p['operator'] = operators
  return p
}

// ---------------------------------------------------------------------------
// Plain-English summary (search cards, notes, emails)
// ---------------------------------------------------------------------------

function money(n: number): string {
  if (n >= 1_000_000) {
    const m = n % 1_000_000 ? (n / 1_000_000).toFixed(2).replace(/0+$/, '').replace(/\.$/, '') : String(n / 1_000_000)
    return `$${m}M`
  }
  if (n >= 1_000) return `$${Math.round(n / 1_000)}K`
  return `$${n}`
}

function rangeText(r: Range | undefined, unit: string, fmt: (n: number) => string = String): string | null {
  if (!r) return null
  if (r.min != null && r.max != null) return r.min === r.max ? `${fmt(r.min)} ${unit}` : `${fmt(r.min)}–${fmt(r.max)} ${unit}`
  if (r.min != null) return `${fmt(r.min)}+ ${unit}`
  if (r.max != null) return `up to ${fmt(r.max)} ${unit}`
  return null
}

const labelOf = (options: readonly Option[], value: string) => options.find((o) => o.value === value)?.label || value

function areaNames(areas: MapArea[] | undefined, type: MapArea['type']): string[] {
  const list = (areas || []).filter((a) => a.type === type)
  if (!list.length) return []
  const named = list.map((a) => a.name).filter((n): n is string => Boolean(n))
  const unnamed = list.length - named.length
  if (unnamed) named.push(type === 'include' ? `${unnamed} map area${unnamed > 1 ? 's' : ''}` : `${unnamed} drawn area${unnamed > 1 ? 's' : ''}`)
  return named
}

export function describeMlsCriteria(input: MlsCriteria): string[] {
  const c = sanitizeMlsCriteria(input)
  const parts: string[] = []
  const type = MLS_PROPERTY_TYPES.find((t) => t.value === c.propertyType)
  parts.push((c.statuses?.length ? c.statuses : ['Active', 'Coming Soon']).join(', '))
  const subs = c.subTypes?.map((s) => labelOf(MLS_SUBTYPES, s)).join(', ')
  if (type || subs) {
    parts.push(
      [type?.label, subs ? (c.subTypeMode === 'not' ? `not ${subs}` : subs) : null].filter(Boolean).join(': '),
    )
  }
  const where = [
    c.cities?.join(', '),
    c.counties?.map((x) => `${x} County`).join(', '),
    c.zips?.length ? `ZIP ${c.zips.join(', ')}` : null,
    c.excludeCities?.length && !c.cities?.length ? `not ${c.excludeCities.join(', ')}` : null,
    c.excludeZips?.length && !c.zips?.length ? `not ZIP ${c.excludeZips.join(', ')}` : null,
    ...areaNames(c.areas, 'include'),
    ...areaNames(c.areas, 'exclude').map((n) => (/^not /i.test(n) ? n : `not ${n}`)),
    c.mlsAreas?.length ? `MLS area ${c.mlsAreas.join(', ')}` : null,
    c.subdivisions?.length ? `Subdivision: ${c.subdivisions.join(', ')}` : null,
    c.streetName ? `${c.streetNumber ? `${c.streetNumber} ` : ''}${c.streetName}` : null,
    c.parcelNumber ? `Parcel ${c.parcelNumber}` : null,
    c.mlsNumbers?.length ? `MLS# ${c.mlsNumbers.join(', ')}` : null,
  ].filter(Boolean)
  parts.push(...(where as string[]))
  for (const text of [
    rangeText(c.price, '', money)?.trim(),
    rangeText(c.beds, 'beds'),
    rangeText(c.fullBaths, 'full baths'),
    rangeText(c.halfBaths, 'half baths'),
    rangeText(c.sqft, 'sq ft', (n) => n.toLocaleString('en-US')),
    rangeText(c.lotAcres, 'acres'),
    rangeText(c.yearBuilt, '', String)?.replace(/^/, 'built ').trim(),
    rangeText(c.garageSpaces, 'garage spaces'),
    rangeText(c.parkingSpaces, 'parking spaces'),
    rangeText(c.stories, 'stories'),
    rangeText(c.unitFloor, '', String)?.replace(/^/, 'floor ').trim(),
    c.hoaFee?.max != null ? `HOA up to ${money(c.hoaFee.max)}/mo` : null,
    c.taxes?.max != null ? `taxes up to ${money(c.taxes.max)}/yr` : null,
  ]) {
    if (text) parts.push(text)
  }
  for (const [key, value] of Object.entries(c.flags || {}) as [FlagKey, YesNo][]) {
    parts.push(`${MLS_FLAGS[key].label}: ${value === 'Y' ? 'Yes' : 'No'}`)
  }
  if (c.furnished?.length) parts.push(`Furnished: ${c.furnished.join(', ')}`)
  for (const [key, sel] of Object.entries(c.features || {}) as [FeatureGroupKey, FeatureSelection][]) {
    const group = MLS_FEATURE_GROUPS[key]
    const values = sel.values.map((v) => labelOf(group.options, v))
    const joiner = sel.mode === 'or' ? ' or ' : sel.mode === 'not' ? ', ' : ' and '
    parts.push(`${group.label}: ${sel.mode === 'not' ? 'none of ' : ''}${values.join(joiner)}`)
  }
  if (c.listOfficeId || c.listOfficeName) parts.push(`Listed by ${c.listOfficeName || c.listOfficeId}`)
  if (c.keywords) parts.push(`Remarks: "${c.keywords}"`)
  for (const { key, label } of MLS_QUALITY_KEYS) {
    const values = c.quality?.[key]
    if (!values?.length) continue
    const names = values.map((v) => MLS_QUALITY_VALUES.find((q) => q.value === v)?.label || v)
    parts.push(`${label} quality: ${names.join(' or ')}`)
  }
  return parts.filter(Boolean)
}

/**
 * Top-level site filters that mirror the criteria, so account pages,
 * "Change my criteria" links and notes keep showing city / price / beds.
 * The MLS criteria object stays the source of truth for matching.
 */
export function mirrorSiteFilters(c: MlsCriteria): Record<string, unknown> {
  const f: Record<string, unknown> = {
    listingStatus: isLeaseCriteria(c) ? 'rent' : 'active',
  }
  if (c.cities) f['city'] = c.cities
  if (c.zips?.length === 1) f['zip'] = c.zips[0]
  if (c.price?.min != null) f['minPrice'] = c.price.min
  if (c.price?.max != null) f['maxPrice'] = c.price.max
  if (c.beds?.min != null) f['minBeds'] = c.beds.min
  if (c.beds?.max != null) f['maxBeds'] = c.beds.max
  if (c.fullBaths?.min != null) f['minBaths'] = c.fullBaths.min
  if (c.sqft?.min != null) f['minSqft'] = c.sqft.min
  if (c.sqft?.max != null) f['maxSqft'] = c.sqft.max
  if (c.flags?.waterfront) f['waterfront'] = c.flags.waterfront
  if (c.flags?.privatePool === 'Y') f['pool'] = 'Y'
  if (c.flags?.senior) f['senior55'] = c.flags.senior
  if (c.flags?.membership === 'Y') f['membership'] = 'Y'
  for (const [key, values] of Object.entries(c.quality || {})) {
    if (values?.length) f[key] = values
  }
  return f
}

/** A-Z by label (numbers in order), the way agents scan a list. */
const byLabel = <T extends { label: string }>(list: readonly T[]): T[] =>
  [...list].sort((a, b) => a.label.localeCompare(b.label, 'en', { numeric: true, sensitivity: 'base' }))
const az = (list: readonly string[]): string[] =>
  [...list].sort((a, b) => a.localeCompare(b, 'en', { numeric: true, sensitivity: 'base' }))

/**
 * Options for the agent screen, served by GET /agent-searches/options.
 * Every list is A-Z except statuses, which keep the listing life-cycle order.
 */
export function mlsCriteriaOptions() {
  return {
    statuses: MLS_STATUSES,
    propertyTypes: byLabel(MLS_PROPERTY_TYPES),
    subTypes: byLabel(MLS_SUBTYPES),
    flags: byLabel(Object.entries(MLS_FLAGS).map(([key, f]) => ({ key, label: f.label }))),
    furnished: az(MLS_FURNISHED),
    featureGroups: byLabel(
      Object.entries(MLS_FEATURE_GROUPS).map(([key, g]) => ({
        key,
        label: g.label,
        options: byLabel(g.options),
      })),
    ),
    counties: az(['Palm Beach', 'Broward', 'Miami-Dade', 'Martin', 'St. Lucie']),
  }
}
