import earcut from 'earcut';
import polygonClipping from 'polygon-clipping';
export const SOUTH_FL_MAP = JSON.stringify([[
        [-81.2, 27.65],
        [-79.9, 27.65],
        [-79.9, 25.05],
        [-81.2, 25.05],
        [-81.2, 27.65],
    ]]);
const isPosition = (value) => Array.isArray(value) &&
    value.length === 2 &&
    value.every((coordinate) => typeof coordinate === 'number' && Number.isFinite(coordinate));
export const closeRing = (input) => {
    const ring = input
        .filter(isPosition)
        .map(([lng, lat]) => [lng, lat]);
    if (ring.length < 3)
        return [];
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
        ring.push([first[0], first[1]]);
    }
    return ring.length >= 4 ? ring : [];
};
export const parseRepliersMap = (value) => {
    let parsed = value;
    if (typeof parsed === 'string') {
        try {
            parsed = JSON.parse(parsed);
        }
        catch {
            return [];
        }
    }
    if (!Array.isArray(parsed))
        return [];
    const rings = parsed.every((ring) => Array.isArray(ring) && ring.every(isPosition))
        ? parsed
        : parsed.flatMap((polygon) => Array.isArray(polygon) ? polygon : []);
    return rings
        .filter((ring) => Array.isArray(ring) && ring.every(isPosition))
        .map(closeRing)
        .filter((ring) => ring.length >= 4);
};
export const triangulate = (multiPolygon) => {
    const triangles = [];
    for (const polygon of multiPolygon) {
        const vertices = [];
        const holes = [];
        for (let ringIndex = 0; ringIndex < polygon.length; ringIndex += 1) {
            const ring = closeRing(polygon[ringIndex]);
            if (ring.length < 4)
                continue;
            if (ringIndex > 0)
                holes.push(vertices.length / 2);
            for (const [lng, lat] of ring.slice(0, -1)) {
                vertices.push(lng, lat);
            }
        }
        const indices = earcut(vertices, holes, 2);
        for (let index = 0; index < indices.length; index += 3) {
            const triangle = [indices[index], indices[index + 1], indices[index + 2]]
                .map((vertexIndex) => [
                vertices[vertexIndex * 2],
                vertices[vertexIndex * 2 + 1],
            ]);
            triangles.push([...triangle, triangle[0]]);
        }
    }
    return triangles;
};
/**
 * Converts `inclusions - exclusions` into simple closed polygons. Repliers
 * treats each map ring as an OR branch and does not expose NOT/hole semantics,
 * so triangulation preserves holes while remaining native-search compatible.
 */
export const subtractPolygonRings = (inclusions, exclusions) => {
    const includePolygons = inclusions
        .map(closeRing)
        .filter((ring) => ring.length >= 4)
        .map((ring) => [ring]);
    if (!includePolygons.length)
        return [];
    const subject = polygonClipping.union(includePolygons[0], ...includePolygons.slice(1));
    const excludePolygons = exclusions
        .map(closeRing)
        .filter((ring) => ring.length >= 4)
        .map((ring) => [ring]);
    if (!excludePolygons.length)
        return triangulate(subject);
    return triangulate(polygonClipping.difference(subject, ...excludePolygons));
};
/**
 * Approximates a circle as a closed polygon ring.
 * @param lat  Center latitude
 * @param lng  Center longitude
 * @param radiusKm  Radius in kilometers
 * @param sides  Number of polygon sides (default 16)
 */
export const buildCircleRing = (lat, lng, radiusKm, sides = 16) => {
    const latRad = (lat * Math.PI) / 180;
    const kmPerDegreeLat = 110.574;
    const kmPerDegreeLng = 111.32 * Math.cos(latRad);
    const ring = [];
    for (let i = 0; i <= sides; i++) {
        const angle = (2 * Math.PI * i) / sides;
        ring.push([
            lng + (radiusKm * Math.sin(angle)) / kmPerDegreeLng,
            lat + (radiusKm * Math.cos(angle)) / kmPerDegreeLat,
        ]);
    }
    return ring;
};
/** Stay under Repliers' 100KB POST body limit, leaving room for the JSON wrapper. */
export const REPLIERS_MAP_BODY_BUDGET = 80_000;
const roundCoord = (value, decimals) => {
    const factor = 10 ** decimals;
    return Math.round(value * factor) / factor;
};
const roundRing = (ring, decimals = 5) => {
    const rounded = [];
    for (const [lng, lat] of ring) {
        const point = [roundCoord(lng, decimals), roundCoord(lat, decimals)];
        const prev = rounded[rounded.length - 1];
        if (prev && prev[0] === point[0] && prev[1] === point[1])
            continue;
        rounded.push(point);
    }
    if (rounded.length > 1) {
        const first = rounded[0];
        const last = rounded[rounded.length - 1];
        if (first[0] === last[0] && first[1] === last[1])
            rounded.pop();
    }
    return closeRing(rounded);
};
const distanceToSegment = (point, start, end) => {
    const dx = end[0] - start[0];
    const dy = end[1] - start[1];
    const lengthSq = dx * dx + dy * dy;
    if (lengthSq === 0)
        return Math.hypot(point[0] - start[0], point[1] - start[1]);
    const t = Math.max(0, Math.min(1, ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) / lengthSq));
    return Math.hypot(point[0] - (start[0] + t * dx), point[1] - (start[1] + t * dy));
};
const rdp = (points, epsilon) => {
    if (points.length < 3)
        return points;
    let maxDistance = 0;
    let index = 0;
    const end = points.length - 1;
    for (let i = 1; i < end; i += 1) {
        const distance = distanceToSegment(points[i], points[0], points[end]);
        if (distance > maxDistance) {
            maxDistance = distance;
            index = i;
        }
    }
    if (maxDistance <= epsilon)
        return [points[0], points[end]];
    const left = rdp(points.slice(0, index + 1), epsilon);
    const right = rdp(points.slice(index), epsilon);
    return [...left.slice(0, -1), ...right];
};
/** Drop boundary detail until a single ring's wire form fits in `budget` bytes. */
const shrinkRingToBudget = (ring, budget) => {
    let current = roundRing(ring);
    let best = current;
    let epsilon = 0.00005;
    for (let attempt = 0; attempt < 8; attempt += 1) {
        if (current.length >= 4)
            best = current;
        if (current.length >= 4 && Buffer.byteLength(JSON.stringify([[current]])) <= budget) {
            return current;
        }
        const next = roundRing(rdp(current.slice(0, -1), epsilon));
        if (next.length < 4)
            return best;
        current = next;
        epsilon *= 2;
    }
    return current.length >= 4 ? current : best;
};
/**
 * Turn a polygon-with-holes into one simple ring. Repliers treats every map
 * ring as a filled OR polygon, so a hole has to be cut out with a bridge
 * instead of a triangle mesh (a mesh of every school zone exceeds 100KB).
 */
const bridgeHoles = (polygon) => {
    let outer = closeRing(polygon[0]).slice(0, -1);
    for (const holeRing of polygon.slice(1)) {
        const hole = closeRing(holeRing).slice(0, -1);
        if (hole.length < 3 || outer.length < 3)
            continue;
        let bestOuter = 0;
        let bestHole = 0;
        let bestDistance = Infinity;
        for (let i = 0; i < outer.length; i += 1) {
            for (let j = 0; j < hole.length; j += 1) {
                const dx = outer[i][0] - hole[j][0];
                const dy = outer[i][1] - hole[j][1];
                const distance = dx * dx + dy * dy;
                if (distance < bestDistance) {
                    bestDistance = distance;
                    bestOuter = i;
                    bestHole = j;
                }
            }
        }
        const bridgedHole = [
            ...hole.slice(bestHole),
            ...hole.slice(0, bestHole),
            hole[bestHole],
        ];
        outer = [
            ...outer.slice(0, bestOuter + 1),
            ...bridgedHole,
            outer[bestOuter],
            ...outer.slice(bestOuter + 1),
        ];
    }
    return closeRing(outer);
};
const multiPolygonToRings = (multiPolygon) => {
    const rings = [];
    for (const polygon of multiPolygon) {
        if (!polygon?.length)
            continue;
        const ring = polygon.length > 1 ? bridgeHoles(polygon) : closeRing(polygon[0]);
        if (ring.length >= 4)
            rings.push(ring);
    }
    return rings;
};
const circleSidesForCount = (count) => {
    if (count > 400)
        return 8;
    if (count > 120)
        return 12;
    return 16;
};
/**
 * Builds a Repliers-compatible `map` string covering all qualifying school zones,
 * clipped to `currentMap` and with `excludeZones` subtracted.
 *
 * Rings stay as polygon outlines. Triangulating them makes a metro-wide school
 * filter larger than Repliers' 100KB body limit.
 *
 * Returns null if no qualifying schools are within the current viewport.
 */
export const buildSchoolMapPolygon = (centers, currentMap, excludeZoneRings = []) => {
    if (!centers.length)
        return null;
    // Parse current map bounds
    const mapRings = parseRepliersMap(currentMap);
    if (!mapRings.length)
        return null;
    // Compute a simple bounding box from the map rings to pre-filter school centers
    let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
    for (const ring of mapRings) {
        for (const [lng, lat] of ring) {
            if (lat < minLat)
                minLat = lat;
            if (lat > maxLat)
                maxLat = lat;
            if (lng < minLng)
                minLng = lng;
            if (lng > maxLng)
                maxLng = lng;
        }
    }
    // Only include school centers that could overlap with the current viewport
    const buffer = 0.1; // ~11km buffer
    const nearby = centers.filter((c) => c.lat >= minLat - buffer && c.lat <= maxLat + buffer &&
        c.lng >= minLng - buffer && c.lng <= maxLng + buffer);
    if (!nearby.length)
        return null;
    const sides = circleSidesForCount(nearby.length);
    const circles = nearby.map(({ lat, lng, radiusKm }) => [
        buildCircleRing(lat, lng, radiusKm, sides),
    ]);
    // Union all circles
    const schoolUnion = polygonClipping.union(circles[0], ...circles.slice(1));
    if (!schoolUnion.length)
        return null;
    // Intersect with the current map bounds
    const mapPolygons = mapRings.map((ring) => [ring]);
    const mapUnion = polygonClipping.union(mapPolygons[0], ...mapPolygons.slice(1));
    const intersected = polygonClipping.intersection(schoolUnion, mapUnion);
    if (!intersected.length)
        return null;
    // Subtract exclude zones if any
    let result = intersected;
    if (excludeZoneRings.length) {
        const excludePolygons = excludeZoneRings
            .map(closeRing)
            .filter((r) => r.length >= 4)
            .map((r) => [r]);
        if (excludePolygons.length) {
            result = polygonClipping.difference(intersected, ...excludePolygons);
        }
    }
    if (!result.length)
        return null;
    const rings = multiPolygonToRings(result)
        .map((ring) => roundRing(ring))
        .filter((ring) => ring.length >= 4);
    return rings.length ? JSON.stringify(rings.map((ring) => [ring])) : null;
};
/**
 * Split a Repliers OR-multipolygon into pieces that each fit in `budget` bytes.
 * School-zone unions are disjoint, so the pieces can be searched separately
 * and their counts added.
 */
export const splitRepliersMap = (map, budget = REPLIERS_MAP_BODY_BUDGET) => {
    const rings = parseRepliersMap(map);
    if (!rings.length)
        return [];
    const chunks = [];
    let batch = [];
    const emit = () => {
        if (!batch.length)
            return;
        chunks.push(JSON.stringify(batch.map((ring) => [ring])));
        batch = [];
    };
    for (const ring of rings) {
        const fitted = shrinkRingToBudget(ring, budget);
        if (fitted.length < 4)
            continue;
        const next = [...batch, fitted];
        const encoded = JSON.stringify(next.map((item) => [item]));
        if (batch.length && Buffer.byteLength(encoded) > budget) {
            emit();
            batch = [fitted];
        }
        else {
            batch = next;
        }
    }
    emit();
    return chunks;
};
export const buildAllowedMap = (inclusionMap, exclusions, fallbackMap) => {
    const inclusions = parseRepliersMap(inclusionMap);
    const fallback = inclusions.length
        ? inclusions
        : parseRepliersMap(fallbackMap);
    const allowed = subtractPolygonRings(fallback, exclusions);
    // Repliers' live API requires true GeoJSON MultiPolygon nesting here.
    // A three-level array is parsed as one Polygon (subsequent rings are holes).
    return allowed.length ? JSON.stringify(allowed.map((ring) => [ring])) : null;
};
//# sourceMappingURL=polygonSearch.js.map