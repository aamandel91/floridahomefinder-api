import joi from 'joi';
export const userBossTagSchema = joi.object().keys({
    tags: joi.array().items(joi.string()).required(),
    userId: joi.number().required()
});
//# sourceMappingURL=boss.js.map