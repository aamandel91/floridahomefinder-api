import { OAuthProviders } from '../constants.js';
import joi from 'joi';
export const oauthUrlSchema = joi.object().keys({
    provider: joi
        .string()
        .valid(...Object.values(OAuthProviders))
        .required()
});
//# sourceMappingURL=oauth.js.map