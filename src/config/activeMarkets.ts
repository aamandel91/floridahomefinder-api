/**
 * BACKEND MARKET CONFIG — mirrors active markets from
 * src/configs/defaults/page-generation.ts (frontend).
 *
 * Mirrored here because the backend can't import from the Next.js source tree
 * (separate tsconfig, separate build), matching the pattern used by
 * backend/src/config/tenant.config.ts. Only the *active* market entries are
 * mirrored — inactive markets (Naples, Tampa, Orlando, etc.) are intentionally
 * omitted so that AI-suggested tags can never name a county/city we don't yet
 * serve.
 *
 * To add or remove a market here, do it in lockstep with page-generation.ts
 * `markets[].active`.
 */

export interface CityEntry {
  name: string
  county: string
  lat?: number
  lng?: number
}

/** Active counties (Florida only, as of 2026-05). */
export const activeCounties: string[] = [
  'Miami-Dade',
  'Broward',
  'Palm Beach',
  'Martin',
  'St. Lucie'
]

/** Active cities, flat list keyed by county. Names and coords match page-generation.ts. */
export const activeCities: CityEntry[] = [
  // Miami-Dade
  { name: 'Miami', county: 'Miami-Dade', lat: 25.7617, lng: -80.1918 },
  { name: 'Miami Beach', county: 'Miami-Dade', lat: 25.7907, lng: -80.13 },
  { name: 'Coral Gables', county: 'Miami-Dade', lat: 25.7215, lng: -80.2684 },
  { name: 'Aventura', county: 'Miami-Dade', lat: 25.9565, lng: -80.1392 },
  { name: 'Sunny Isles Beach', county: 'Miami-Dade', lat: 25.9434, lng: -80.1228 },
  { name: 'Bal Harbour', county: 'Miami-Dade', lat: 25.8898, lng: -80.1267 },
  { name: 'Bay Harbor Islands', county: 'Miami-Dade', lat: 25.8881, lng: -80.1339 },
  { name: 'Surfside', county: 'Miami-Dade', lat: 25.8787, lng: -80.1259 },
  { name: 'Doral', county: 'Miami-Dade', lat: 25.8195, lng: -80.3553 },
  { name: 'Hialeah', county: 'Miami-Dade', lat: 25.8576, lng: -80.2781 },
  { name: 'Homestead', county: 'Miami-Dade', lat: 25.4687, lng: -80.4776 },
  { name: 'Kendall', county: 'Miami-Dade', lat: 25.6793, lng: -80.3173 },
  { name: 'Pinecrest', county: 'Miami-Dade', lat: 25.6648, lng: -80.3083 },
  { name: 'South Miami', county: 'Miami-Dade', lat: 25.7076, lng: -80.2934 },
  { name: 'Cutler Bay', county: 'Miami-Dade', lat: 25.5773, lng: -80.3469 },
  { name: 'Key Biscayne', county: 'Miami-Dade', lat: 25.6938, lng: -80.1626 },
  { name: 'Coconut Grove', county: 'Miami-Dade', lat: 25.7282, lng: -80.2434 },
  { name: 'Brickell', county: 'Miami-Dade', lat: 25.7605, lng: -80.1939 },
  { name: 'Wynwood', county: 'Miami-Dade', lat: 25.801, lng: -80.1995 },
  { name: 'Miami Lakes', county: 'Miami-Dade', lat: 25.9087, lng: -80.3084 },
  { name: 'North Miami Beach', county: 'Miami-Dade', lat: 25.9331, lng: -80.1625 },
  { name: 'Palmetto Bay', county: 'Miami-Dade', lat: 25.622, lng: -80.3242 },
  // Added 2026-12-18: smaller towns with their own MLS city name (old Sierra pages, blog links)
  { name: 'North Miami', county: 'Miami-Dade', lat: 25.8963, lng: -80.1611 },
  { name: 'Miami Gardens', county: 'Miami-Dade', lat: 25.9452, lng: -80.2424 },
  { name: 'Florida City', county: 'Miami-Dade', lat: 25.4503, lng: -80.4851 },
  { name: 'North Bay Village', county: 'Miami-Dade', lat: 25.8478, lng: -80.1502 },
  { name: 'Miami Shores', county: 'Miami-Dade', lat: 25.866, lng: -80.1867 },
  { name: 'Opa Locka', county: 'Miami-Dade', lat: 25.9045, lng: -80.2455 },
  { name: 'Miami Springs', county: 'Miami-Dade', lat: 25.8165, lng: -80.2887 },
  { name: 'Hialeah Gardens', county: 'Miami-Dade', lat: 25.8754, lng: -80.342 },
  { name: 'Sweetwater', county: 'Miami-Dade', lat: 25.7671, lng: -80.3755 },
  { name: 'Biscayne Park', county: 'Miami-Dade', lat: 25.8837, lng: -80.1812 },
  { name: 'El Portal', county: 'Miami-Dade', lat: 25.8558, lng: -80.1939 },
  { name: 'Golden Beach', county: 'Miami-Dade', lat: 25.9628, lng: -80.1202 },
  // Broward
  { name: 'Fort Lauderdale', county: 'Broward', lat: 26.1224, lng: -80.1373 },
  { name: 'Coral Springs', county: 'Broward', lat: 26.271, lng: -80.2706 },
  { name: 'Pompano Beach', county: 'Broward', lat: 26.2378, lng: -80.1248 },
  { name: 'Deerfield Beach', county: 'Broward', lat: 26.3184, lng: -80.0998 },
  { name: 'Hollywood', county: 'Broward', lat: 26.0112, lng: -80.1495 },
  { name: 'Plantation', county: 'Broward', lat: 26.1275, lng: -80.2331 },
  { name: 'Davie', county: 'Broward', lat: 26.0628, lng: -80.2331 },
  { name: 'Weston', county: 'Broward', lat: 26.1003, lng: -80.3998 },
  { name: 'Coconut Creek', county: 'Broward', lat: 26.2515, lng: -80.1789 },
  { name: 'Parkland', county: 'Broward', lat: 26.3104, lng: -80.237 },
  { name: 'Sunrise', county: 'Broward', lat: 26.1339, lng: -80.267 },
  { name: 'Tamarac', county: 'Broward', lat: 26.2129, lng: -80.2497 },
  { name: 'Lighthouse Point', county: 'Broward', lat: 26.2756, lng: -80.0876 },
  { name: 'Hallandale Beach', county: 'Broward', lat: 25.9812, lng: -80.1484 },
  { name: 'Pembroke Pines', county: 'Broward', lat: 26.0034, lng: -80.2241 },
  { name: 'Miramar', county: 'Broward', lat: 25.9873, lng: -80.2323 },
  { name: 'Cooper City', county: 'Broward', lat: 26.0584, lng: -80.2717 },
  { name: 'Margate', county: 'Broward', lat: 26.2445, lng: -80.2064 },
  { name: 'Lauderdale by the Sea', county: 'Broward', lat: 26.1912, lng: -80.0951 },
  // Added 2026-12-18: smaller towns with their own MLS city name (old Sierra pages, blog links)
  { name: 'Lauderhill', county: 'Broward', lat: 26.1673, lng: -80.2252 },
  { name: 'Oakland Park', county: 'Broward', lat: 26.1764, lng: -80.1485 },
  { name: 'Dania Beach', county: 'Broward', lat: 26.0537, lng: -80.1486 },
  { name: 'Lauderdale Lakes', county: 'Broward', lat: 26.1664, lng: -80.212 },
  { name: 'North Lauderdale', county: 'Broward', lat: 26.2112, lng: -80.2246 },
  { name: 'Wilton Manors', county: 'Broward', lat: 26.1603, lng: -80.1432 },
  { name: 'Hillsboro Beach', county: 'Broward', lat: 26.2944, lng: -80.0786 },
  { name: 'Southwest Ranches', county: 'Broward', lat: 26.0508, lng: -80.3763 },
  { name: 'West Park', county: 'Broward', lat: 25.983, lng: -80.1896 },
  { name: 'Sea Ranch Lakes', county: 'Broward', lat: 26.1998, lng: -80.0978 },
  // Palm Beach
  { name: 'Boca Raton', county: 'Palm Beach', lat: 26.3683, lng: -80.1289 },
  { name: 'West Palm Beach', county: 'Palm Beach', lat: 26.7153, lng: -80.0534 },
  { name: 'Delray Beach', county: 'Palm Beach', lat: 26.4615, lng: -80.0728 },
  { name: 'Boynton Beach', county: 'Palm Beach', lat: 26.5318, lng: -80.0905 },
  { name: 'Palm Beach Gardens', county: 'Palm Beach', lat: 26.8234, lng: -80.1387 },
  { name: 'Jupiter', county: 'Palm Beach', lat: 26.9342, lng: -80.0942 },
  { name: 'Wellington', county: 'Palm Beach', lat: 26.6618, lng: -80.2414 },
  { name: 'Lake Worth', county: 'Palm Beach', lat: 26.6151, lng: -80.0573 },
  { name: 'Greenacres', county: 'Palm Beach', lat: 26.6276, lng: -80.1256 },
  { name: 'Royal Palm Beach', county: 'Palm Beach', lat: 26.7087, lng: -80.2306 },
  { name: 'Palm Beach', county: 'Palm Beach', lat: 26.7056, lng: -80.0364 },
  { name: 'Juno Beach', county: 'Palm Beach', lat: 26.8784, lng: -80.0534 },
  { name: 'Tequesta', county: 'Palm Beach', lat: 26.9659, lng: -80.1253 },
  { name: 'Loxahatchee', county: 'Palm Beach', lat: 26.684, lng: -80.2625 },
  // Added 2026-12-18: smaller towns with their own MLS city name (old Sierra pages, blog links)
  { name: 'Lake Worth Beach', county: 'Palm Beach', lat: 26.6127, lng: -80.0554 },
  { name: 'North Palm Beach', county: 'Palm Beach', lat: 26.8322, lng: -80.0597 },
  { name: 'Riviera Beach', county: 'Palm Beach', lat: 26.7879, lng: -80.0653 },
  { name: 'Singer Island', county: 'Palm Beach', lat: 26.7926, lng: -80.0339 },
  { name: 'Highland Beach', county: 'Palm Beach', lat: 26.4126, lng: -80.0658 },
  { name: 'Palm Springs', county: 'Palm Beach', lat: 26.6422, lng: -80.096 },
  { name: 'Lantana', county: 'Palm Beach', lat: 26.5848, lng: -80.053 },
  { name: 'The Acreage', county: 'Palm Beach', lat: 26.7656, lng: -80.3049 },
  { name: 'Lake Park', county: 'Palm Beach', lat: 26.7948, lng: -80.0537 },
  { name: 'South Palm Beach', county: 'Palm Beach', lat: 26.5897, lng: -80.0383 },
  { name: 'Westlake', county: 'Palm Beach', lat: 26.7546, lng: -80.2888 },
  { name: 'Hypoluxo', county: 'Palm Beach', lat: 26.5658, lng: -80.0519 },
  { name: 'Ocean Ridge', county: 'Palm Beach', lat: 26.5164, lng: -80.051 },
  { name: 'Loxahatchee Groves', county: 'Palm Beach', lat: 26.7071, lng: -80.2733 },
  { name: 'Belle Glade', county: 'Palm Beach', lat: 26.682, lng: -80.6749 },
  { name: 'Palm Beach Shores', county: 'Palm Beach', lat: 26.7787, lng: -80.0345 },
  { name: 'Atlantis', county: 'Palm Beach', lat: 26.5975, lng: -80.0974 },
  { name: 'Pahokee', county: 'Palm Beach', lat: 26.8186, lng: -80.6658 },
  { name: 'Gulf Stream', county: 'Palm Beach', lat: 26.4969, lng: -80.0545 },
  { name: 'Manalapan', county: 'Palm Beach', lat: 26.5653, lng: -80.0423 },
  // Martin
  { name: 'Stuart', county: 'Martin', lat: 27.1973, lng: -80.2528 },
  { name: 'Palm City', county: 'Martin', lat: 27.1689, lng: -80.2664 },
  { name: 'Hobe Sound', county: 'Martin', lat: 27.0639, lng: -80.1378 },
  { name: 'Jensen Beach', county: 'Martin', lat: 27.2478, lng: -80.2289 },
  { name: 'Indiantown', county: 'Martin', lat: 27.0275, lng: -80.4878 },
  { name: 'Port Salerno', county: 'Martin', lat: 27.1456, lng: -80.2003 },
  { name: 'Rio', county: 'Martin', lat: 27.2117, lng: -80.2275 },
  { name: 'Sewalls Point', county: 'Martin', lat: 27.1951, lng: -80.2017 },
  // Added 2026-12-18: smaller towns with their own MLS city name (old Sierra pages, blog links)
  { name: 'Jupiter Island', county: 'Martin', lat: 27.0601, lng: -80.115 },
  // St. Lucie
  { name: 'Port St. Lucie', county: 'St. Lucie', lat: 27.2939, lng: -80.3503 },
  { name: 'Fort Pierce', county: 'St. Lucie', lat: 27.4467, lng: -80.3256 },
  { name: 'Tradition', county: 'St. Lucie', lat: 27.2725, lng: -80.4147 },
  { name: 'St. Lucie West', county: 'St. Lucie', lat: 27.3097, lng: -80.4042 },
  { name: 'Hutchinson Island', county: 'St. Lucie', lat: 27.3203, lng: -80.2378 },
  { name: 'White City', county: 'St. Lucie', lat: 27.3878, lng: -80.3544 },
  { name: 'Lakewood Park', county: 'St. Lucie', lat: 27.5267, lng: -80.3914 },
]

/**
 * Curated neighborhoods (sub-city locales). Empty for now — the frontend
 * page-generation system does not yet enumerate neighborhoods. Some city
 * entries like 'Brickell', 'Wynwood', 'Coconut Grove' are technically Miami
 * neighborhoods but live in activeCities for SEO page-generation reasons; we
 * don't double-count them here.
 */
export const activeNeighborhoods: string[] = []

/** Lowercased URL-safe slug. Mirrors slugify in RelatedBlogPostsService. */
export function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
}

/**
 * The name this MLS uses for a city or county. Repliers city and area filters
 * are exact, and the feed spells St. Lucie without the period:
 * "Port St. Lucie" has 0 listings, "Port St Lucie" has ~2,500.
 */
export function mlsPlaceName(name: string): string {
  return name.replace(/\./g, '').trim()
}
