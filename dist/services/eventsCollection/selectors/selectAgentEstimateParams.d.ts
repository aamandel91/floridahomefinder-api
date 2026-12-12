import BaseEventCollectionSelector, { EventsCollectionPropertiesSelector } from './baseEventCollectionSelector.js';
import { AgentCreateEstimateDto } from '../../../validate/agent.js';
import RepliersService from '../../../services/repliers.js';
import { type AppConfig } from '../../../config.js';
import UserService from '../../../services/user.js';
import RepliersAgents from '../../../services/repliers/agents.js';
import BossService from '../../../services/boss.js';
export default class SelectAgentEstimateParams extends BaseEventCollectionSelector {
    protected usersService: UserService;
    protected repliers: RepliersService;
    protected agentsService: RepliersAgents;
    protected bossService: BossService;
    protected config: AppConfig;
    constructor(usersService: UserService, repliers: RepliersService, agentsService: RepliersAgents, bossService: BossService, config: AppConfig);
    select: EventsCollectionPropertiesSelector;
    getOwner(estimate: AgentCreateEstimateDto): Promise<{
        emails: {
            value: string;
            type: string;
        }[];
        phones: {
            value: string;
            type: string;
        }[];
    } | {
        emails?: undefined;
        phones?: undefined;
    }>;
}
//# sourceMappingURL=selectAgentEstimateParams.d.ts.map