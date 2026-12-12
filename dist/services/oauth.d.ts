import { OAuthProviders } from '../constants.js';
import type { AppConfig } from '../config.js';
import AuthService, { AuthResponseDto } from './auth.js';
import { IncomingMessage } from 'http';
import RepliersClients from './repliers/clients.js';
import RepliersAgents from './repliers/agents.js';
import OAuthBaseAdapter from './oauth/base.js';
import EventsCollectionService from './eventsCollection/eventsCollection.js';
import BossService from './boss.js';
import SelectClientRegistrationParams from './eventsCollection/selectors/selectClientRegistrationParams.js';
import TrafficSourceService from './trafficSource.js';
import type { Logger } from 'pino';
export default class OAuthService {
    private logger;
    private config;
    private repliersClients;
    private repliersAgents;
    private authService;
    private eventsCollection;
    private boss;
    private registerClientSelector;
    private trafficSourceService;
    private adapters;
    constructor(logger: Logger, config: AppConfig, repliersClients: RepliersClients, repliersAgents: RepliersAgents, authService: AuthService, eventsCollection: EventsCollectionService, boss: BossService, registerClientSelector: SelectClientRegistrationParams, trafficSourceService: TrafficSourceService, oauthGoogleAdapter: OAuthBaseAdapter, oauthFacebookAdapter: OAuthBaseAdapter);
    url(provider: OAuthProviders): Promise<string>;
    callback(provider: OAuthProviders, req: IncomingMessage): Promise<AuthResponseDto>;
    private getAgentWithEmail;
    private agentLogin;
    private reportClientRegistration;
}
//# sourceMappingURL=oauth.d.ts.map