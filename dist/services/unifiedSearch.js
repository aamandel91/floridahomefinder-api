import { AreaModel } from '../models/Area.js';
import { ClubModel } from '../models/Club.js';
import _debug from 'debug';
const debug = _debug('repliers:services:unifiedSearch');
// Florida geographic center and search parameters
const FLORIDA_CENTER_LAT = 27.6648;
const FLORIDA_CENTER_LNG = -81.5158;
const FLORIDA_RADIUS_METERS = 450000;
const FLORIDA_DEFAULT_ZOOM = 10;
const MAX_DB_RESULTS = 5;
const MAX_GOOGLE_RESULTS = 4;
function computeCentroid(boundary) {
    if (!boundary || boundary.length === 0)
        return null;
    const ring = boundary[0];
    if (!ring || ring.length === 0)
        return null;
    const lngSum = ring.reduce((s, p) => s + p[0], 0);
    const latSum = ring.reduce((s, p) => s + p[1], 0);
    return { lat: latSum / ring.length, lng: lngSum / ring.length };
}
function isFloridaResult(description) {
    return (description.includes(', FL') ||
        description.includes(', Florida') ||
        description.toLowerCase().includes(', fl '));
}
export default class UnifiedSearchService {
    googleService;
    constructor(googleService) {
        this.googleService = googleService;
    }
    async search(q) {
        if (!q || q.trim().length < 2) {
            return { areas: [], clubs: [], addresses: [], cities: [] };
        }
        const googleResults = await this.searchGooglePlaces(q);
        return {
            areas: [],
            clubs: [],
            addresses: googleResults.addresses,
            cities: googleResults.cities
        };
    }
    async searchAreas(q) {
        try {
            const docs = await AreaModel.find({
                status: 'published',
                name: { $regex: q.trim(), $options: 'i' }
            })
                .limit(MAX_DB_RESULTS)
                .lean();
            return docs.map((doc) => {
                const centroid = computeCentroid(doc.boundary);
                return {
                    type: 'area',
                    label: doc.name,
                    sublabel: 'Area',
                    slug: doc.slug,
                    lat: centroid?.lat ?? FLORIDA_CENTER_LAT,
                    lng: centroid?.lng ?? FLORIDA_CENTER_LNG,
                    zoom: centroid ? 11 : FLORIDA_DEFAULT_ZOOM
                };
            });
        }
        catch (err) {
            debug('[searchAreas] error: %o', err);
            return [];
        }
    }
    async searchClubs(q) {
        try {
            const docs = await ClubModel.find({
                status: 'published',
                name: { $regex: q.trim(), $options: 'i' }
            })
                .limit(MAX_DB_RESULTS)
                .lean();
            return docs.map((doc) => {
                const centroid = computeCentroid(doc.boundary);
                return {
                    type: 'club',
                    label: doc.name,
                    sublabel: 'Club',
                    slug: doc.slug,
                    lat: centroid?.lat ?? FLORIDA_CENTER_LAT,
                    lng: centroid?.lng ?? FLORIDA_CENTER_LNG,
                    zoom: centroid ? 12 : FLORIDA_DEFAULT_ZOOM
                };
            });
        }
        catch (err) {
            debug('[searchClubs] error: %o', err);
            return [];
        }
    }
    async searchGooglePlaces(q) {
        if (!this.googleService) {
            return { addresses: [], cities: [] };
        }
        try {
            const sharedParams = {
                language: 'en',
                location: `${FLORIDA_CENTER_LAT},${FLORIDA_CENTER_LNG}`,
                radius: FLORIDA_RADIUS_METERS,
                strictbounds: true,
                components: 'country:us',
                sessiontoken: `unified-${Date.now()}`
            };
            const [addressResponse, cityResponse] = await Promise.allSettled([
                this.googleService.autocomplete({
                    ...sharedParams,
                    input: q,
                    types: 'address'
                }),
                this.googleService.autocomplete({
                    ...sharedParams,
                    input: q,
                    types: '(cities)'
                })
            ]);
            const addressPredictions = addressResponse.status === 'fulfilled' &&
                addressResponse.value.status === 'OK'
                ? addressResponse.value.predictions
                    .filter((p) => isFloridaResult(p.description))
                    .slice(0, MAX_GOOGLE_RESULTS)
                : [];
            const cityPredictions = cityResponse.status === 'fulfilled' &&
                cityResponse.value.status === 'OK'
                ? cityResponse.value.predictions
                    .filter((p) => isFloridaResult(p.description))
                    .slice(0, MAX_GOOGLE_RESULTS)
                : [];
            const [addressResults, cityResults] = await Promise.all([
                this.resolveLatLng(addressPredictions, 'address'),
                this.resolveLatLng(cityPredictions, 'city')
            ]);
            return { addresses: addressResults, cities: cityResults };
        }
        catch (err) {
            debug('[searchGooglePlaces] error: %o', err);
            return { addresses: [], cities: [] };
        }
    }
    async resolveLatLng(predictions, type) {
        const results = await Promise.allSettled(predictions.map(async (prediction) => {
            const details = await this.googleService.placeDetails(prediction.place_id);
            if (details.status !== 'OK' || !details.result?.geometry?.location) {
                return null;
            }
            const { lat, lng } = details.result.geometry.location;
            return {
                type,
                label: prediction.structured_formatting.main_text,
                sublabel: prediction.structured_formatting.secondary_text,
                lat,
                lng,
                zoom: type === 'city' ? 12 : 14
            };
        }));
        return results
            .filter((r) => r.status === 'fulfilled' && r.value !== null)
            .map((r) => r.value);
    }
}
//# sourceMappingURL=unifiedSearch.js.map