import axios from 'axios';
import _debug from 'debug';
import { ApiError } from '../lib/errors.js';
const debug = _debug('repliers:services:google');
export default class GoogledService {
    config;
    axios;
    constructor(config) {
        this.config = config;
        this.axios = axios.create({
            baseURL: this.config.googlemaps.base_url,
            timeout: this.config.googlemaps.timeout_ms,
            headers: {
                'Content-Type': 'application/json'
            },
            params: {
                key: this.config.googlemaps.key
            }
        });
    }
    async request(method, url, params) {
        let options = {
            method,
            url
        };
        options = {
            ...options,
            params
        };
        try {
            const axiosResponse = await this.axios.request(options);
            return axiosResponse.data;
        }
        catch (e) {
            const status = e?.response?.status;
            const responseData = e?.response?.data;
            debug('[Google] request failed: url=%s params=%o status=%s message=%s', url, params, status, e?.message);
            throw new ApiError('Google API error', status, responseData ?? { message: e?.message ?? 'Unknown error' });
        }
    }
    async autocomplete(params) {
        return this.request('GET', '/place/autocomplete/json', params);
    }
    async placeDetails(placeId) {
        return this.request('GET', '/place/details/json', { place_id: placeId, fields: 'geometry,name,formatted_address' });
    }
}
//# sourceMappingURL=google.js.map