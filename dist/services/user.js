import _ from 'lodash';
export default class UserService {
    repliers;
    config;
    constructor(repliers, config) {
        this.repliers = repliers;
        this.config = config;
    }
    update(params) {
        return this.repliers.clients.update({
            ...params
        });
    }
    async info(clientId) {
        const info = await this.repliers.clients.get(clientId);
        const communities = info.tags?.split(',') || [];
        return {
            ...info,
            communities
        };
    }
    async agent(clientId) {
        const agent = clientId
            ? await this.userAgent(clientId)
            : await this.getDefaultAgent();
        return _.pick(agent, ['email', 'phone', 'fname', 'lname', 'avatar']);
    }
    async getDefaultAgent() {
        const defaultAgentId = this.config.repliers.clients.defaultAgentId;
        return this.repliers.agents.get(defaultAgentId);
    }
    async userAgent(clientId) {
        const info = await this.repliers.clients.get(clientId);
        return this.repliers.agents.get(info.agentId);
    }
}
//# sourceMappingURL=user.js.map