import joi from 'joi';
import { SocialProvider } from '../../constants.js';
const socialProviderOptionalSchema = joi
    .string()
    .valid(...Object.values(SocialProvider));
const socialProviderSchema = socialProviderOptionalSchema.required();
export const userSocialUrlSchema = joi.object({
    provider: socialProviderSchema
});
export const userSocialCallbackSchema = joi.object({
    email: joi.string().email().required(),
    provider: socialProviderSchema
});
export const userSocialRefreshSchema = joi.object({
    email: joi.string().email().required(),
    provider: socialProviderSchema
});
export const userSocialUnlinkSchema = joi.object({
    email: joi.string().email().required(),
    provider: socialProviderSchema
});
export const userSocialGetTokensSchema = joi.object({
    email: joi.string().email().required(),
    provider: socialProviderOptionalSchema
});
//# sourceMappingURL=social.js.map