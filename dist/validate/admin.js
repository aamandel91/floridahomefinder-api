import joi from 'joi';
const adminCreateAgentSchemaKeys = {
    externalId: joi.alternatives(joi.number().integer(), joi.string()),
    fname: joi.string().required(),
    lname: joi.string().required(),
    phone: joi.string().required().min(10).max(20),
    email: joi.string().required(),
    brokerage: joi.string().required(),
    designation: joi.string().required(),
    avatar: joi.string().optional(),
    status: joi.boolean().optional(),
    location: joi
        .object({
        latitude: joi.string().required(),
        longitude: joi.string().required()
    })
        .optional()
};
export const adminCreateAgentSchema = joi.object(adminCreateAgentSchemaKeys);
export const adminCreateAgentBatchSchema = joi
    .array()
    .items(joi.object(adminCreateAgentSchemaKeys));
export const adminUpdateAgentSchema = adminCreateAgentSchema.fork(Object.keys(adminCreateAgentSchemaKeys), (schema) => schema.optional())
    .keys({
    agentId: joi.number().required()
})
    .min(2);
export const adminGetAgentsSchema = joi.object({
    offset: joi.number().integer().min(0).default(0),
    limit: joi.number().integer().min(1).max(100).default(10)
});
//# sourceMappingURL=admin.js.map