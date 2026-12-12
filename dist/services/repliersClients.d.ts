import type { Logger } from 'pino';
import RepliersClients from './repliers/clients.js';
import mongoose from 'mongoose';
export interface SiteUserRecord {
    id: string;
    email: string;
    name?: string | null;
    phone?: string | null;
    repliers_client_id?: number | null;
}
export interface ProvisionResult {
    repliersClientId: number | null;
    agentId: number;
    skipped?: 'no-agent-id' | 'already-provisioned';
}
export default class RepliersClientsService {
    private logger;
    private repliersClients;
    constructor(logger: Logger, repliersClients: RepliersClients);
    provisionForUser(user: SiteUserRecord): Promise<ProvisionResult>;
    reassignAgent(userId: string, newAgentId: number, _reason?: string): Promise<void>;
    getCurrentAssignedAgent(_userId: string): Promise<{
        agentId: number;
        assignedAt: Date;
    } | null>;
    backfillMissing(limit?: number): Promise<{
        attempted: number;
        provisioned: number;
    }>;
}
export declare function toSiteUserRecord(doc: {
    _id: mongoose.Types.ObjectId;
    email: string;
    name?: string;
    phone?: string;
    repliersClientId?: number;
}): SiteUserRecord;
//# sourceMappingURL=repliersClients.d.ts.map