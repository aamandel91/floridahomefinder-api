import { DEFAULT_SEARCH_AREA_BOUNDS } from '../lib/searchAreaBounds.js';
export const SEARCH_AREA_KEY = 'search_area';
export const DEFAULT_SEARCH_AREA = {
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
};
//# sourceMappingURL=searchArea.js.map