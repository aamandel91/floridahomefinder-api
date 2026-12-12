// import axios from "axios";
import _debug from 'debug';
const debug = _debug('repliers:services:OAuthGoogleAdapter');
export default class OAuthGoogleAdapter {
    config;
    constructor(config) {
        this.config = config;
    }
    async extractUserInfo(payload, _access_token) {
        const userProfile = {
            agentId: this.config.repliers.clients.defaultAgentId,
            email: payload['email'],
            fname: payload['given_name'],
            lname: payload['family_name'],
            status: true
        };
        debug('userProfile: %o', userProfile);
        return userProfile;
    }
}
//# sourceMappingURL=google.js.map