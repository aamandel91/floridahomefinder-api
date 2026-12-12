import joi from 'joi';
import { contactMessageSchema, contactNameSchema, emailSchema, phoneSchema } from '../../validate/common.js';
export const contactContactusSchema = joi
    .object()
    .keys({
    name: contactNameSchema.required(),
    email: emailSchema.required(),
    message: contactMessageSchema.required(),
    phone: phoneSchema,
    clientId: joi.number()
});
//# sourceMappingURL=polsinello.js.map