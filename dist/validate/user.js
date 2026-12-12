import joi from 'joi';
import { phoneSchema } from './common.js';
export const userUpdateSchema = joi.object().keys({
    fname: joi.string(),
    lname: joi.string(),
    phone: phoneSchema.allow(null),
    preferences: joi.object().keys({
        email: joi.boolean(),
        sms: joi.boolean(),
        unsubscribe: joi.boolean()
    }),
    status: joi.boolean(),
    tags: joi.array().items(joi.string()),
    clientId: joi.number()
});
//# sourceMappingURL=user.js.map