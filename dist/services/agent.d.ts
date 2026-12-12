import RepliersClients from './repliers/clients.js';
import RepliersEstimate from './repliers/estimate.js';
import RepliersMessages from './repliers/messages.js';
import { AgentCreateClientDto, AgentCreateEstimateDto, AgentCreateMessageDto, AgentGetBossPeopleDto, AgentGetClientsDto, AgentGetEstimateDto, AgentGetMessagesDto, AgentSendEstimateDto, AgentUpdateClientDto, AgentUpdateEstimateDto } from '../validate/agent.js';
import BossService from './boss.js';
import { SyncRepository, PeopleSyncRepository } from '../repository/sync.js';
import SyncService from './sync.js';
import { type AppConfig } from '../config.js';
export default class AgentService {
    private repliersClients;
    private repliersEstimates;
    private repliersMessages;
    private boss;
    private syncRepo;
    private peopleSyncRepo;
    private syncService;
    private config;
    constructor(repliersClients: RepliersClients, repliersEstimates: RepliersEstimate, repliersMessages: RepliersMessages, boss: BossService, syncRepo: SyncRepository, peopleSyncRepo: PeopleSyncRepository, syncService: SyncService, config: AppConfig);
    checkSignature(clientId: string, signature: string | string[] | undefined): Promise<[boolean, number?]>;
    createClient(params: AgentCreateClientDto): Promise<import("./repliers/clients.js").RplClientsCreateResponse>;
    createEstimate(params: AgentCreateEstimateDto): Promise<import("./repliers/estimate.js").RplEstimateSingle | import("./repliers/estimate.js").RplEstimateAddResponse>;
    createMessage(params: AgentCreateMessageDto): Promise<import("./repliers/messages.js").RplMessagesSendResponse>;
    getEstimate(params: AgentGetEstimateDto): Promise<import("./repliers/estimate.js").RplEstimateGetResponse>;
    sendEstimate(params: AgentSendEstimateDto): Promise<import("./repliers/estimate.js").RplEstimateGetResponse>;
    getMessages(params: AgentGetMessagesDto): Promise<import("./repliers/messages.js").RplMessagesGetResponse>;
    checkClient(clientId: string, agentId: string): Promise<boolean>;
    getClients(params: AgentGetClientsDto): Promise<import("./repliers/clients.js").RplClientsFilterResponse>;
    updateClient(params: AgentUpdateClientDto): Promise<import("./repliers/clients.js").RplClientsUpdateResponse>;
    updateEstimate(params: Omit<AgentUpdateEstimateDto, 'agentId'>): Promise<import("./repliers/estimate.js").RplEstimateGetResponse>;
    getBossPeople(params: AgentGetBossPeopleDto): Promise<import("./boss.js").BossPeopleGetResponse>;
    syncBossPeople(params: AgentGetBossPeopleDto): Promise<{
        synced: number;
    }>;
}
//# sourceMappingURL=agent.d.ts.map