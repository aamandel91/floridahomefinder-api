import type { MultiPolygon } from 'polygon-clipping';
export type Position = [number, number];
export type Ring = Position[];
export declare const SOUTH_FL_MAP: string;
export declare const closeRing: (input: Ring) => Ring;
export declare const parseRepliersMap: (value: unknown) => Ring[];
export declare const triangulate: (multiPolygon: MultiPolygon) => Ring[];
/**
 * Converts `inclusions - exclusions` into simple closed polygons. Repliers
 * treats each map ring as an OR branch and does not expose NOT/hole semantics,
 * so triangulation preserves holes while remaining native-search compatible.
 */
export declare const subtractPolygonRings: (inclusions: Ring[], exclusions: Ring[]) => Ring[];
/**
 * Approximates a circle as a closed polygon ring.
 * @param lat  Center latitude
 * @param lng  Center longitude
 * @param radiusKm  Radius in kilometers
 * @param sides  Number of polygon sides (default 16)
 */
export declare const buildCircleRing: (lat: number, lng: number, radiusKm: number, sides?: number) => Ring;
/** Stay under Repliers' 100KB POST body limit, leaving room for the JSON wrapper. */
export declare const REPLIERS_MAP_BODY_BUDGET = 80000;
/**
 * Builds a Repliers-compatible `map` string covering all qualifying school zones,
 * clipped to `currentMap` and with `excludeZones` subtracted.
 *
 * Rings stay as polygon outlines. Triangulating them makes a metro-wide school
 * filter larger than Repliers' 100KB body limit.
 *
 * Returns null if no qualifying schools are within the current viewport.
 */
export declare const buildSchoolMapPolygon: (centers: Array<{
    lat: number;
    lng: number;
    radiusKm: number;
}>, currentMap: unknown, excludeZoneRings?: Ring[]) => string | null;
/**
 * Split a Repliers OR-multipolygon into pieces that each fit in `budget` bytes.
 * School-zone unions are disjoint, so the pieces can be searched separately
 * and their counts added.
 */
export declare const splitRepliersMap: (map: string, budget?: number) => string[];
export declare const buildAllowedMap: (inclusionMap: unknown, exclusions: Ring[], fallbackMap: unknown) => string | null;
//# sourceMappingURL=polygonSearch.d.ts.map