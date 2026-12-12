import { UserRole } from '../constants.js';
import { ApiError } from '../lib/errors.js';
import jwt from 'jsonwebtoken';
import { agentProfilKeys, userProfilKeys, } from './auth.js';
import _ from 'lodash';
import _debug from 'debug';
import { getOAuthClient } from './oauthClients.js';
const debug = _debug('repliers:services:oauth');
export default class OAuthService {
    logger;
    config;
    repliersClients;
    repliersAgents;
    authService;
    eventsCollection;
    boss;
    registerClientSelector;
    trafficSourceService;
    adapters;
    constructor(logger, config, repliersClients, repliersAgents, authService, eventsCollection, boss, registerClientSelector, trafficSourceService, oauthGoogleAdapter, oauthFacebookAdapter) {
        this.logger = logger;
        this.config = config;
        this.repliersClients = repliersClients;
        this.repliersAgents = repliersAgents;
        this.authService = authService;
        this.eventsCollection = eventsCollection;
        this.boss = boss;
        this.registerClientSelector = registerClientSelector;
        this.trafficSourceService = trafficSourceService;
        this.adapters = {
            google: oauthGoogleAdapter,
            facebook: oauthFacebookAdapter,
        };
    }
    async url(provider) {
        const client = await getOAuthClient(provider);
        const scopes = this.config.auth.oauth[provider].scopes;
        return client.authorizationUrl({
            scope: scopes,
        });
    }
    async callback(provider, req) {
        debug('callback for %s', provider);
        const client = await getOAuthClient(provider);
        const params = client.callbackParams(req);
        const redirectUri = this.config.auth.oauth[provider].redirect_uri;
        const tokens = await client.callback(redirectUri, params);
        if (!tokens.id_token) {
            this.logger.error({ data: { req } }, `400 - [OAuthService: callback]: No id_token received from ${provider}`);
            throw new ApiError(`No id_token recieved from ${provider}, probably insufficient scopes configured for app`, 400);
        }
        const userInfo = jwt.decode(tokens.id_token, { json: true });
        if (!userInfo) {
            throw new ApiError(`Cant decode id_token from ${provider}`, 400);
        }
        debug('userInfo: %O', userInfo);
        const maybeClients = await this.repliersClients.filter({
            email: userInfo['email'],
        });
        let user;
        const payload = {};
        if (maybeClients.clients[0] === undefined) {
            const maybeAgents = await this.repliersAgents.filter({
                email: userInfo['email'],
                status: true,
            });
            const maybeAgent = this.getAgentWithEmail(userInfo['email'], maybeAgents.agents);
            if (maybeAgent) {
                debug('Agent logging in: %O', maybeAgent);
                return this.agentLogin(maybeAgent);
            }
            const userProfile = await this.adapters[provider].extractUserInfo(userInfo, tokens.access_token);
            user = await this.repliersClients.create({ ...userProfile });
            this.reportClientRegistration(user, provider);
        }
        else {
            user = maybeClients.clients[0];
        }
        payload['email'] = userInfo['email'];
        payload['sub'] = user.clientId.toString();
        const token = await this.authService.generateToken(payload);
        const profile = _.pick(user, userProfilKeys);
        return { token, profile };
    }
    getAgentWithEmail(email, agents) {
        return agents.find((agent) => agent.email.toLowerCase() === email.toLowerCase());
    }
    async agentLogin(agent) {
        const fubUser = await this.boss.getUsers({ email: agent.email });
        const payload = {
            email: agent.email,
            sub: agent.agentId.toString(),
            role: UserRole.Agent,
            external: {
                fub_id: fubUser?.users?.[0]?.id,
            },
        };
        const token = await this.authService.generateToken(payload);
        const profile = _.pick(agent, agentProfilKeys);
        return { token, profile };
    }
    async reportClientRegistration(user, provider) {
        const trafficSource = await this.trafficSourceService.getTrafficSource(user.clientId);
        let trafficSourceForReport;
        if (trafficSource) {
            trafficSourceForReport = {};
            if (trafficSource.utmSource !== undefined)
                trafficSourceForReport.utmSource = trafficSource.utmSource;
            if (trafficSource.utmMedium !== undefined)
                trafficSourceForReport.utmMedium = trafficSource.utmMedium;
            if (trafficSource.utmCampaign !== undefined)
                trafficSourceForReport.utmCampaign = trafficSource.utmCampaign;
            if (trafficSource.trafficType !== undefined)
                trafficSourceForReport.trafficType = trafficSource.trafficType;
            if (trafficSource.landingPage !== undefined)
                trafficSourceForReport.landingPage = trafficSource.landingPage;
        }
        const selectInput = { user, provider };
        if (trafficSourceForReport !== undefined)
            selectInput['trafficSource'] = trafficSourceForReport;
        const params = await this.registerClientSelector.select(selectInput);
        if (!params) {
            debug('reportClientRegistration: params is null');
            return;
        }
        this.eventsCollection.eventsCreate(params);
    }
}
//# sourceMappingURL=oauth.js.map