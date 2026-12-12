/**
 * Published-club match for a listing.
 *
 * A club matches only when the point is inside its boundary, or the MLS
 * neighborhood exactly equals one of the club's `repliersFilters.neighborhood`
 * values or an admin subdivision-group raw spelling. Substring names
 * ("mizner", "polo") are not a match — they put another club's amenities on
 * the wrong homes.
 *
 * Mirrors `matchPublishedClub` in the frontend.
 */
function pointInPolygon(point, polygon) {
    const [px, py] = point;
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [xi, yi] = polygon[i];
        const [xj, yj] = polygon[j];
        if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) {
            inside = !inside;
        }
    }
    return inside;
}
function exactNames(club) {
    const names = new Set();
    for (const value of club.repliersFilters?.neighborhood ?? []) {
        const key = value?.trim().toLowerCase();
        if (key)
            names.add(key);
    }
    for (const value of club.subdivisionRaws ?? []) {
        const key = value?.trim().toLowerCase();
        if (key)
            names.add(key);
    }
    return names;
}
function sortForMatch(clubs) {
    return [...clubs].sort((a, b) => {
        const orderA = a.orderIndex ?? 0;
        const orderB = b.orderIndex ?? 0;
        if (orderA !== orderB)
            return orderA - orderB;
        return (a.tier ?? 99) - (b.tier ?? 99);
    });
}
export function pickMatchingClub(clubs, opts) {
    if (!clubs.length)
        return null;
    const neighborhoodLower = opts.neighborhood?.toLowerCase().trim() ?? '';
    const lat = opts.lat != null && Number.isFinite(opts.lat) ? opts.lat : undefined;
    const lng = opts.lng != null && Number.isFinite(opts.lng) ? opts.lng : undefined;
    let best = null;
    let bestScore = 0;
    for (const club of sortForMatch(clubs)) {
        let score = 0;
        if (lat !== undefined && lng !== undefined && club.boundary?.length) {
            const ring = club.boundary[0];
            if (ring?.length && pointInPolygon([lng, lat], ring))
                score += 4;
        }
        if (neighborhoodLower && exactNames(club).has(neighborhoodLower)) {
            score += 2;
        }
        if (score > bestScore) {
            bestScore = score;
            best = club;
        }
    }
    return bestScore >= 2 ? best : null;
}
//# sourceMappingURL=clubMatch.js.map