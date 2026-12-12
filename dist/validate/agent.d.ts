import joi from 'joi';
import { RplClientsCreateDto, RplClientsFilterRequest, RplClientsUpdateRequest } from '../services/repliers/clients.js';
import { RplMessagesGetDto, RplMessagesSendDto } from '../services/repliers/messages.js';
import { RplEstimateAddDto } from '../services/repliers/estimate.js';
import { EstimateGetDto } from './estimate.js';
export declare const agentIdSchema: joi.NumberSchema<number>;
export interface AgentCreateClientDto extends RplClientsCreateDto {
}
export interface AgentCreateEstimateDto extends RplEstimateAddDto {
    agentId: number;
}
export type AgentGetEstimateDto = EstimateGetDto & {
    agentId: number;
    clientId: number;
};
export interface AgentDeleteEstimateDto {
    agentId: number;
    estimateId: number;
}
export interface AgentSendEstimateDto {
    agentId: number;
    estimateId: number;
}
export interface AgentCreateMessageDto extends RplMessagesSendDto {
}
export interface AgentGetMessagesDto extends RplMessagesGetDto {
    clientId: number;
    agentId: number;
    estimateId?: number;
}
export interface AgentUpdateEstimateDto extends Omit<RplEstimateAddDto, 'boardId'> {
    agentId: number;
    estimateId: number;
}
export declare const agentsUpdateEstimateSchema: joi.ObjectSchema<AgentUpdateEstimateDto>;
export declare const agentsDeleteEstimateSchema: joi.ObjectSchema<AgentDeleteEstimateDto>;
export declare const agentsCreateClientSchema: joi.ObjectSchema<AgentCreateClientDto>;
export declare const agentsCreateEstimateSchema: joi.ObjectSchema<AgentCreateEstimateDto>;
export declare const agentsGetEstimateSchema: joi.ObjectSchema<AgentGetEstimateDto>;
export declare const agentsSendEstimateSchema: joi.ObjectSchema<AgentSendEstimateDto>;
export declare const agentsCreateMessageSchema: joi.ObjectSchema<AgentCreateMessageDto>;
export declare const agentsGetMessagesSchema: joi.ObjectSchema<AgentGetMessagesDto>;
export interface AgentGetBossPeopleDto {
    assignedUserId: number;
    agentId: number;
    tags?: string;
}
export declare const agentGetBossPeopleSchema: joi.ObjectSchema<AgentGetBossPeopleDto>;
export interface AgentGetClientsDto extends RplClientsFilterRequest {
    agentId: number;
}
export declare const agentGetClientsSchema: joi.ObjectSchema<AgentGetClientsDto>;
export declare const agentGetSingleClientsSchema: joi.ObjectSchema<AgentGetClientsDto>;
export interface AgentUpdateClientDto extends RplClientsUpdateRequest {
}
export declare const agentUpdateClientSchema: joi.ObjectSchema<AgentUpdateClientDto>;
//# sourceMappingURL=agent.d.ts.map