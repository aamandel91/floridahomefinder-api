import joi from 'joi';
import { contactMessageSchema, contactNameSchema, dateSchema, emailSchema, mlsNumberSchema, phoneSchema } from './common.js';
import { overrides } from './overrides/overrides.js';
import config from '../config.js';
const customValidators = overrides(config.settings.validationVersion);
export const contactContactusSchema = customValidators.contactContactusSchema ||
    joi.object().keys({
        name: contactNameSchema.required(),
        email: emailSchema.required(),
        phone: phoneSchema.required(),
        message: contactMessageSchema.required(),
        clientId: joi.number()
    });
/**
 * @openapi
 *  components:
 *     schemas:
 *        ContactScheduleMethod:
 *           type: string
 *           enum: [InPerson, LiveVideo]
 */
export var ContactScheduleMethod;
(function (ContactScheduleMethod) {
    ContactScheduleMethod["InPerson"] = "InPerson";
    ContactScheduleMethod["LiveVideo"] = "LiveVideo";
})(ContactScheduleMethod || (ContactScheduleMethod = {}));
export const contactScheduleSchema = joi.object().keys({
    name: contactNameSchema.required(),
    email: emailSchema.required(),
    phone: phoneSchema.required(),
    method: joi
        .string()
        .valid(...Object.values(ContactScheduleMethod))
        .required(),
    date: dateSchema.required(),
    time: joi.string().min(4).max(12).required(),
    mlsNumber: mlsNumberSchema.required(),
    // don't we need board id to make sure we can find by mlsNumber?
    clientId: joi.number()
});
export const contactScheduleEstimateSchema = joi
    .object()
    .keys({
    name: contactNameSchema.required(),
    email: emailSchema.required(),
    phone: phoneSchema,
    date: dateSchema.required(),
    time: joi.string().min(4).max(12).required(),
    estimateId: joi.number().required(),
    clientId: joi.number()
});
export const contactRequestInfoSchema = joi
    .object()
    .keys({
    name: contactNameSchema.required(),
    email: emailSchema.required(),
    phone: phoneSchema.required(),
    message: contactMessageSchema.required(),
    mlsNumber: mlsNumberSchema.required(),
    clientId: joi.number()
});
//# sourceMappingURL=contact.js.map