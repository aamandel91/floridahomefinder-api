import RepliersService from './repliers.js';
import { RplClientsUpdateDto } from './repliers/clients.js';
import { type AppConfig } from '../config.js';
export default class UserService {
    private repliers;
    private config;
    constructor(repliers: RepliersService, config: AppConfig);
    update(params: RplClientsUpdateDto): Promise<import("./repliers/clients.js").RplClientsUpdateResponse>;
    info(clientId: number): Promise<{
        communities: string[];
        clientId: number;
        agentId: number;
        fname: string;
        lname: string;
        phone: string;
        email: string;
        proxyEmail: string;
        status: boolean;
        lastActivity: null | unknown;
        tags: string;
        preferences: {
            email: boolean;
            sms: boolean;
            unsubscribe: boolean;
            whatsapp: boolean;
        };
        expiryDate: null | unknown;
        searches?: unknown[];
        createdOn: string;
        estimates?: import("./repliers/estimate.js").RplEstimateSingle[];
        externalId: string | null;
        data: Record<string, unknown>;
    }>;
    agent(clientId?: number): Promise<Pick<import("./repliers/agents.js").RplAgentsAgent, "email" | "phone" | "fname" | "lname" | "avatar">>;
    private getDefaultAgent;
    private userAgent;
}
//# sourceMappingURL=user.d.ts.map