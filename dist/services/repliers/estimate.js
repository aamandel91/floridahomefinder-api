import RepliersBase from './base.js';
export default class RepliersEstimate extends RepliersBase {
    add(params) {
        return this.request('POST', `/estimates`, {}, params);
    }
    get(params) {
        return this.request('GET', '/estimates', params);
    }
    delete(params) {
        return this.request('DELETE', `/estimates/${params.estimateId}`);
    }
    patch(params) {
        const { estimateId, ...data } = params;
        return this.request('PATCH', `/estimates/${params.estimateId}`, {}, data);
    }
}
//# sourceMappingURL=estimate.js.map