import { calcSignature } from '../lib/utils.js';
export default class AgentService {
    repliersClients;
    repliersEstimates;
    repliersMessages;
    boss;
    syncRepo;
    peopleSyncRepo;
    syncService;
    config;
    constructor(repliersClients, repliersEstimates, repliersMessages, boss, 
    // by @sokol8: TEMP COMMENT TO MAKE THINGS BUILD
    syncRepo, peopleSyncRepo, syncService, config) {
        this.repliersClients = repliersClients;
        this.repliersEstimates = repliersEstimates;
        this.repliersMessages = repliersMessages;
        this.boss = boss;
        this.syncRepo = syncRepo;
        this.peopleSyncRepo = peopleSyncRepo;
        this.syncService = syncService;
        this.config = config;
    }
    async checkSignature(clientId, signature) {
        if (!signature) {
            return [true];
        }
        const expectedSignature = calcSignature(clientId, this.config.auth.agents_signature_salt);
        if (signature === expectedSignature) {
            const client = await this.repliersClients.get(parseInt(clientId));
            return [true, client.agentId];
        }
        return [false];
    }
    async createClient(params) {
        return this.repliersClients.create({
            ...params
        });
    }
    async createEstimate(params) {
        return this.repliersEstimates.add({
            ...params
        });
    }
    async createMessage(params) {
        return this.repliersMessages.send({
            sender: 'agent',
            agentId: params.agentId,
            clientId: params.clientId,
            content: params.content
        });
    }
    async getEstimate(params) {
        return this.repliersEstimates.get({
            ...params
        });
    }
    async sendEstimate(params) {
        return this.repliersEstimates.patch({
            estimateId: params.estimateId,
            sendEmailNow: true
        });
    }
    async getMessages(params) {
        return this.repliersMessages.get({
            ...params
        });
    }
    async checkClient(clientId, agentId) {
        const res = await this.getClients({
            clientId: parseInt(clientId),
            agentId: parseInt(agentId),
            showSavedSearches: false,
            showEstimates: false
        });
        return res.clients.at(0)?.agentId.toString() === agentId;
    }
    async getClients(params) {
        return this.repliersClients.filter({
            ...params
        });
    }
    async updateClient(params) {
        return this.repliersClients.update({
            ...params
        });
    }
    async updateEstimate(params) {
        return this.repliersEstimates.patch({
            ...params
        });
    }
    async getBossPeople(params) {
        return this.boss.getPeople({
            ...params
        });
    }
    async syncBossPeople(params) {
        const bossPeople = await this.boss.getPeople({
            ...params
        });
        if (bossPeople.people.length === 0) {
            return {
                synced: 0
            };
        }
        const [tx, sync] = await this.syncRepo.startSync();
        const people = bossPeople.people.map((person) => {
            return {
                sync_id: sync.id,
                payload: person,
                user_id: params.assignedUserId,
                people_id: person.id,
                agent_id: params.agentId,
                status: 'PENDING'
            };
        });
        const peoples = await this.peopleSyncRepo.createPeople(people, tx);
        await tx.commit();
        for (const person of peoples) {
            await this.syncService.publishUpsert(person.id, person.payload);
        }
        return {
            synced: peoples.length
        };
    }
}
//# sourceMappingURL=agent.js.map