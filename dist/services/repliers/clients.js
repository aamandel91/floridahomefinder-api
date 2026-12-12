import RepliersBase from './base.js';
export default class RepliersClients extends RepliersBase {
    create(params) {
        return this.request('POST', `/clients`, {}, params);
    }
    update(params) {
        const { clientId, ...updates } = params;
        return this.request('PATCH', `/clients/${clientId}`, {}, updates);
    }
    delete(clientId) {
        return this.request('DELETE', `/clients/${clientId}`);
    }
    get(clientId) {
        return this.request('GET', `/clients/${clientId}`);
    }
    filter(params) {
        return this.request('GET', '/clients', params);
    }
    getTags() {
        return this.request('GET', '/clients/tags');
    }
    renameTag(params) {
        return this.request('PATCH', `/clients/tags/${params.tag}`, {}, {
            label: params.label
        });
    }
}
//# sourceMappingURL=clients.js.map