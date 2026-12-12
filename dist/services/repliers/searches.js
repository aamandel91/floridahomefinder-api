import RepliersBase from './base.js';
export default class RepliersSearches extends RepliersBase {
    create(params) {
        return this.request('POST', `/searches`, {}, params);
    }
    update(params) {
        const { searchId, ...updates } = params;
        return this.request('PATCH', `/searches/${searchId}`, {}, updates);
    }
    filter(params) {
        return this.request('GET', `/searches`, params);
    }
    delete(searchId) {
        return this.request('DELETE', `/searches/${searchId}`);
    }
    get(searchId) {
        return this.request('GET', `/searches/${searchId}`);
    }
    matches(searchId, params) {
        return this.request('GET', `/searches/${searchId}/matches`, params);
    }
}
//# sourceMappingURL=searches.js.map