import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAllowedMap, buildSchoolMapPolygon, parseRepliersMap, REPLIERS_MAP_BODY_BUDGET, splitRepliersMap, subtractPolygonRings, } from './polygonSearch.js';
const area = (ring) => Math.abs(ring.slice(0, -1).reduce((sum, [x1, y1], index) => {
    const [x2, y2] = ring[index + 1];
    return sum + x1 * y2 - x2 * y1;
}, 0) / 2);
test('subtracts an exclusion and triangulates the remaining polygon hole', () => {
    const outer = [[0, 0], [10, 0], [10, 10], [0, 10]];
    const excluded = [[3, 3], [7, 3], [7, 7], [3, 7]];
    const allowed = subtractPolygonRings([outer], [excluded]);
    assert.ok(allowed.length > 1);
    assert.ok(allowed.every((ring) => ring.length === 4 &&
        ring[0][0] === ring[3][0] &&
        ring[0][1] === ring[3][1]));
    assert.ok(Math.abs(allowed.reduce((sum, ring) => sum + area(ring), 0) - 84) < 1e-9);
});
test('builds a serialized Repliers OR multipolygon from open rings', () => {
    const map = buildAllowedMap(JSON.stringify([[[0, 0], [10, 0], [10, 10], [0, 10]]]), [[[3, 3], [7, 3], [7, 7], [3, 7]]], undefined);
    assert.ok(map);
    const wireMap = JSON.parse(map);
    assert.ok(Array.isArray(wireMap[0]?.[0]?.[0]));
    assert.ok(parseRepliersMap(map).length > 1);
});
const pointInRing = (lng, lat, ring) => {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
        const [xi, yi] = ring[i];
        const [xj, yj] = ring[j];
        const intersects = (yi > lat) !== (yj > lat)
            && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi;
        if (intersects)
            inside = !inside;
    }
    return inside;
};
test('school zones stay under the Repliers body budget without collapsing to triangles', () => {
    const centers = Array.from({ length: 180 }, (_, index) => ({
        lat: 25.3 + (index % 18) * 0.12,
        lng: -80.8 + Math.floor(index / 18) * 0.08,
        radiusKm: index % 3 === 0 ? 2.5 : 3.5,
    }));
    const viewport = JSON.stringify([[
            [-80.9, 27.5],
            [-80.0, 27.5],
            [-80.0, 25.2],
            [-80.9, 25.2],
            [-80.9, 27.5],
        ]]);
    const map = buildSchoolMapPolygon(centers, viewport, []);
    assert.ok(map);
    assert.ok(Buffer.byteLength(map) < REPLIERS_MAP_BODY_BUDGET);
    const rings = parseRepliersMap(map);
    assert.ok(rings.some((ring) => ring.length > 5));
    assert.ok(rings.some((ring) => pointInRing(-80.8, 25.3, ring)));
});
test('splits an oversized school map into budget-sized disjoint pieces', () => {
    const centers = Array.from({ length: 80 }, (_, index) => ({
        lat: 25.4 + (index % 10) * 0.2,
        lng: -80.7 + Math.floor(index / 10) * 0.1,
        radiusKm: 1.2,
    }));
    const viewport = JSON.stringify([[
            [-81, 27.6],
            [-79.9, 27.6],
            [-79.9, 25.2],
            [-81, 25.2],
            [-81, 27.6],
        ]]);
    const map = buildSchoolMapPolygon(centers, viewport, []);
    assert.ok(map);
    const pieces = splitRepliersMap(map, 8_000);
    assert.ok(pieces.length > 1);
    assert.ok(pieces.every((piece) => Buffer.byteLength(piece) <= 8_000));
    const original = parseRepliersMap(map).length;
    const split = pieces.reduce((sum, piece) => sum + parseRepliersMap(piece).length, 0);
    assert.equal(split, original);
});
test('a school-zone exclusion stays outside the returned rings', () => {
    const viewport = JSON.stringify([[
            [-80.2, 26.3],
            [-79.8, 26.3],
            [-79.8, 25.9],
            [-80.2, 25.9],
            [-80.2, 26.3],
        ]]);
    const map = buildSchoolMapPolygon([{ lat: 26.1, lng: -80.0, radiusKm: 4 }], viewport, [[[-80.02, 26.08], [-79.98, 26.08], [-79.98, 26.12], [-80.02, 26.12], [-80.02, 26.08]]]);
    assert.ok(map);
    const rings = parseRepliersMap(map);
    assert.equal(rings.some((ring) => pointInRing(-80.0, 26.1, ring)), false);
    assert.equal(rings.some((ring) => pointInRing(-80.0, 26.07, ring)), true);
});
test('returns no allowed map when exclusions cover the inclusion', () => {
    assert.equal(buildAllowedMap([[[0, 0], [1, 0], [1, 1], [0, 1]]], [[[-1, -1], [2, -1], [2, 2], [-1, 2]]], undefined), null);
});
//# sourceMappingURL=polygonSearch.test.js.map