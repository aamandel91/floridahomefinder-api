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
  // Martin
  { name: 'Stuart', county: 'Martin', lat: 27.1973, lng: -80.2528 },
  { name: 'Palm City', county: 'Martin', lat: 27.1689, lng: -80.2664 },
  { name: 'Hobe Sound', county: 'Martin', lat: 27.0639, lng: -80.1378 },
  { name: 'Jensen Beach', county: 'Martin', lat: 27.2478, lng: -80.2289 },
  { name: 'Indiantown', county: 'Martin', lat: 27.0275, lng: -80.4878 },
  { name: 'Port Salerno', county: 'Martin', lat: 27.1456, lng: -80.2003 },
  { name: 'Rio', county: 'Martin', lat: 27.2117, lng: -80.2275 },
  { name: 'Sewalls Point', county: 'Martin', lat: 27.1951, lng: -80.2017 },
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
