import joi from 'joi';
import { emailSchema, phoneSchema } from './common.js';
export const userOtpSchema = joi
    .object()
    .keys({
    code: joi.string().length(6).required()
})
    .required()
    .label('otp');
export const userLoginSchema = joi
    .object()
    .keys({
    email: emailSchema,
    phone: phoneSchema
})
    .or('email', 'phone')
    .required()
    .label('credentials');
export const userSignupSchema = joi.object().keys({
    fname: joi.string().required(),
    lname: joi.string().required(),
    email: emailSchema.required(),
    phone: phoneSchema.required(), // Make phone required for all registrations
    referer: joi.string(),
    utmSource: joi.string().allow(''),
    utmMedium: joi.string().allow(''),
    utmCampaign: joi.string().allow(''),
    utmTerm: joi.string().allow(''),
    utmContent: joi.string().allow(''),
    landingPage: joi.string().allow('')
});
export const authRepliersTokenSchema = joi.object().keys({
    token: joi.string().uuid().required()
});
export const authEmbedSchema = joi.object().keys({
    context: joi.string().required(),
    signature: joi.string().required()
});
//# sourceMappingURL=auth.js.map