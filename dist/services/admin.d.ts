import BossService from './boss.js';
import RepliersAgents from './repliers/agents.js';
import { BossUsersGetDto, RplCreateAgentDto, RplUpdateAgentDto } from '../validate/admin.js';
export default class AdminService {
    private readonly boss;
    private readonly repliersAgents;
    constructor(boss: BossService, repliersAgents: RepliersAgents);
    getAgents(params: BossUsersGetDto): Promise<{
        agents: any[];
        limit: number;
        offset: number;
        total: number;
    }>;
    createAgentsBatch(params: RplCreateAgentDto[]): Promise<any[]>;
    stringifyError(error: unknown): string;
    updateAgent(params: RplUpdateAgentDto): Promise<import("./repliers/agents.js").RplAgentsUpdateResponse>;
}
//# sourceMappingURL=admin.d.ts.map