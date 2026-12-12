import https from 'node:https';
import config from '../config.js';
export const DEFAULT_SEARCH_AREA_BOUNDS = {
    minLng: -81.2,
    maxLng: -79.9,
    minLat: 25.05,
    maxLat: 27.65,
};
function fetchGoogleBounds(query) {
    const key = config.googlemaps.key;
    if (!key)
        return Promise.resolve(null);
    const url = `${config.googlemaps.base_url}/geocode/json` +
        `?address=${encodeURIComponent(query)}` +
        `&key=${key}`;
    return new Promise((resolve) => {
        https
            .get(url, (res) => {
            let data = '';
            res.on('data', (chunk) => (data += chunk));
            res.on('end', () => {
                try {
                    const json = JSON.parse(data);
                    const result = json.results?.[0];
                    if (!result)
                        return resolve(null);
                    const geo = result.geometry?.bounds ?? result.geometry?.viewport;
                    if (!geo)
                        return resolve(null);
                    resolve({
                        ne: [geo.northeast.lng, geo.northeast.lat],
                        sw: [geo.southwest.lng, geo.southwest.lat],
                    });
                }
                catch {
                    resolve(null);
                }
            });
        })
            .on('error', () => resolve(null));
    });
}
/** Derive a bounding box from county/city names via Google Geocoding. */
export async function computeBoundsFromAreas(counties, cities) {
    const allBounds = [];
    for (const county of counties) {
        const result = await fetchGoogleBounds(`${county} County, Florida, USA`);
        if (result)
            allBounds.push(result);
    }
    for (const city of cities) {
        const result = await fetchGoogleBounds(`${city}, Florida, USA`);
        if (result)
            allBounds.push(result);
    }
    if (allBounds.length === 0)
        return DEFAULT_SEARCH_AREA_BOUNDS;
    return {
        minLng: Math.min(...allBounds.map((b) => b.sw[0])),
        maxLng: Math.max(...allBounds.map((b) => b.ne[0])),
        minLat: Math.min(...allBounds.map((b) => b.sw[1])),
        maxLat: Math.max(...allBounds.map((b) => b.ne[1])),
    };
}
//# sourceMappingURL=searchAreaBounds.js.map