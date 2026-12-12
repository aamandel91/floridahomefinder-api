import joi from 'joi';
import { BossUsersGetRequest } from 'services/boss.js';
import { RplAgentsCreateRequest } from 'services/repliers/agents.js';
export interface RplCreateAgentDto extends RplAgentsCreateRequest {
}
export declare const adminCreateAgentSchema: joi.ObjectSchema<RplCreateAgentDto>;
export declare const adminCreateAgentBatchSchema: joi.ArraySchema<any[]>;
export interface RplUpdateAgentDto extends Partial<RplCreateAgentDto> {
    agentId: number;
}
export declare const adminUpdateAgentSchema: joi.ObjectSchema<RplUpdateAgentDto>;
export interface BossUsersGetDto extends BossUsersGetRequest {
}
export declare const adminGetAgentsSchema: joi.ObjectSchema<BossUsersGetDto>;
//# sourceMappingURL=admin.d.ts.map