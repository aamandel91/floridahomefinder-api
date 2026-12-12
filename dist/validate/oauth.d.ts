import { OAuthProviders } from '../constants.js';
import joi from 'joi';
export declare const oauthUrlSchema: joi.ObjectSchema<OAuthUrlSchema>;
export interface OAuthUrlSchema {
    provider: OAuthProviders;
}
//# sourceMappingURL=oauth.d.ts.map