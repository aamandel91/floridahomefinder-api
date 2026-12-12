export default class OAuthFacebookAdapter {
    config;
    constructor(config) {
        this.config = config;
    }
    async extractUserInfo(payload) {
        return {
            agentId: this.config.repliers.clients.defaultAgentId,
            email: payload['email'],
            fname: payload['given_name'],
            lname: payload['family_name'],
            status: true
        };
    }
}
//# sourceMappingURL=facebook.js.map