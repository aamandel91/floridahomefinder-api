import type { SearchAreaBounds } from '../lib/searchAreaBounds.js'
import { DEFAULT_SEARCH_AREA_BOUNDS } from '../lib/searchAreaBounds.js'

export type { SearchAreaBounds }

export interface SearchAreaZone {
  id: string
  name: string
  polygon: [number, number][][] | null
}

export interface SearchAreaConfig {
  zones: SearchAreaZone[]
  bounds: SearchAreaBounds
  selectedCounties?: string[]
  selectedCities?: string[]
  /** Admin-drawn include polygon — defines the primary service area */
  includePolygon?: [number, number][][] | null
  /** Admin-drawn exclude polygon — always filters out listings within this area sitewide */
  excludePolygon?: [number, number][][] | null
}

export const SEARCH_AREA_KEY = 'search_area'

export const DEFAULT_SEARCH_AREA: SearchAreaConfig = {
  zones: [
    {
      id: 'south-florida',
      name: 'South Florida (Miami-Dade, Broward, Palm Beach, Martin, St. Lucie)',
      polygon: [
        [
          [-81.2, 27.65],
          [-79.9, 27.65],
          [-79.9, 25.05],
          [-81.2, 25.05],
          [-81.2, 27.65],
        ],
      ],
    },
  ],
  bounds: DEFAULT_SEARCH_AREA_BOUNDS,
  selectedCounties: [],
  selectedCities: [],
}
