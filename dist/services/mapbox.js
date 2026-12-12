import axios from 'axios';
import { randomUUID } from 'crypto';
import _debug from 'debug';
import { ApiError } from '../lib/errors.js';
const debug = _debug('repliers:services:mapbox');
export default class MapboxService {
    config;
    axios;
    constructor(config) {
        this.config = config;
        this.axios = axios.create({
            baseURL: this.config.mapbox.base_url,
            timeout: this.config.mapbox.timeout_ms,
            headers: {
                'Content-Type': 'application/json'
            },
            params: {
                access_token: this.config.mapbox.access_token
                // session_token: randomUUID(), // think about real session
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
            debug('[Mapbox] request failed: url=%s params=%o status=%s message=%s', url, params, status, e?.message);
            throw new ApiError('Mapbox API error', status, responseData ?? { message: e?.message ?? 'Unknown error' });
        }
    }
    async suggest(session_token, params) {
        return this.request('GET', '/suggest', {
            ...params,
            session_token: session_token || randomUUID()
        });
    }
}
//# sourceMappingURL=mapbox.js.map