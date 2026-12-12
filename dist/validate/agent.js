import joi from 'joi';
import { estimateAddSchema, estimateBaseSchema } from './estimate.js';
export const agentIdSchema = joi.number().required();
export const agentsUpdateEstimateSchema = estimateBaseSchema.keys({
    agentId: agentIdSchema,
    estimateId: joi.number().required()
});
export const agentsDeleteEstimateSchema = joi.object({
    agentId: agentIdSchema,
    estimateId: joi.number().required()
});
const agentsCreateClientSchemaKeys = {
    agentId: joi.number().required(),
    email: joi.string().email().required(),
    fname: joi.string(),
    lname: joi.string(),
    phone: joi.string(),
    status: joi.boolean().required(),
    preferences: joi.object({
        email: joi.boolean().default(true),
        sms: joi.boolean().default(true),
        unsubscribe: joi.boolean().default(false)
    }),
    tags: joi.array().items(joi.string())
};
export const agentsCreateClientSchema = joi.object(agentsCreateClientSchemaKeys);
export const agentsCreateEstimateSchema = estimateAddSchema.keys({
    agentId: agentIdSchema
});
export const agentsGetEstimateSchema = joi.object({
    agentId: agentIdSchema,
    clientId: joi.number().required()
});
export const agentsSendEstimateSchema = joi
    .object()
    .keys({
    agentId: agentIdSchema,
    estimateId: joi.number().required()
});
export const agentsCreateMessageSchema = joi.object({
    agentId: agentIdSchema,
    clientId: joi.number().required(),
    content: joi
        .object({
        message: joi.string().required(),
        links: joi.array().items(joi.string()),
        pictures: joi.array().items(joi.string()),
        listings: joi.array().items(joi.string()),
        searches: joi.array().items(joi.number())
    })
        .min(1)
        .required()
});
export const agentsGetMessagesSchema = joi.object({
    agentId: agentIdSchema,
    clientId: joi.number().required(),
    endTime: joi.string(),
    startTime: joi.string(),
    messageId: joi.number(),
    message: joi.string(),
    pageNum: joi.number(),
    resultsPerPage: joi.number(),
    sender: joi.string().allow('agent', 'client'),
    status: joi.bool().strict(),
    token: joi.string(),
    estimateId: joi.number()
});
export const agentGetBossPeopleSchema = joi.object({
    assignedUserId: joi.number().required().messages({
        'any.required': 'You need an account in FollowUpBoss, contact administroator to create one'
    }),
    agentId: agentIdSchema,
    tags: joi.string()
});
export const agentGetClientsSchema = joi.object({
    agentId: agentIdSchema,
    clientId: joi.number(),
    condition: joi.string().allow('EXACT', 'CONTAINS'),
    email: joi.string().email(),
    fname: joi.string(),
    lname: joi.string(),
    keywords: joi.string(),
    operator: joi.string().allow('AND', 'OR'),
    pageNum: joi.number().default(1),
    resultsPerPage: joi.number().default(100),
    tags: joi.string(),
    phone: joi.number(),
    status: joi.boolean(),
    showSavedSearches: joi.boolean().default(false),
    showEstimates: joi.boolean().default(true)
});
export const agentGetSingleClientsSchema = joi.object({
    agentId: agentIdSchema,
    clientId: joi.number().required(),
    showSavedSearches: joi.boolean().default(false),
    showEstimates: joi.boolean().default(true)
});
export const agentUpdateClientSchema = agentsCreateClientSchema.fork(Object.keys(agentsCreateClientSchemaKeys), (schema) => schema.optional()).keys({
    clientId: joi.number().required()
});
//# sourceMappingURL=agent.js.map