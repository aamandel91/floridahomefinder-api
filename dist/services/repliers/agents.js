import RepliersBase from './base.js';
export default class RepliersAgents extends RepliersBase {
    filter(params) {
        return this.request('GET', '/agents', params);
    }
    get(agentId) {
        return this.request('GET', `/agents/${agentId}`);
    }
    create(params) {
        return this.request('POST', '/agents', {}, params);
    }
    update(params) {
        const { agentId, ...updates } = params;
        return this.request('PATCH', `/agents/${agentId}`, {}, updates);
    }
}
//# sourceMappingURL=agents.js.map