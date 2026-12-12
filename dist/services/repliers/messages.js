import RepliersBase from './base.js';
export default class RepliersMessages extends RepliersBase {
    async send(params) {
        return this.request('POST', '/messages', {}, params);
    }
    async get(params) {
        return this.request('GET', '/messages', params);
    }
}
//# sourceMappingURL=messages.js.map