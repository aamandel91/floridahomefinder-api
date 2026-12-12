import joi from 'joi';
import { SocialProvider } from '../../constants.js';
export interface UserSocialUrlDto {
    provider: SocialProvider;
}
export declare const userSocialUrlSchema: joi.ObjectSchema<UserSocialUrlDto>;
export interface UserSocialCallbackDto {
    email: string;
    provider: SocialProvider;
}
export declare const userSocialCallbackSchema: joi.ObjectSchema<UserSocialCallbackDto>;
export interface UserSocialRefreshDto {
    email: string;
    provider: SocialProvider;
}
export declare const userSocialRefreshSchema: joi.ObjectSchema<UserSocialRefreshDto>;
export interface UserSocialUnlinkDto {
    email: string;
    provider: SocialProvider;
}
export declare const userSocialUnlinkSchema: joi.ObjectSchema<UserSocialUnlinkDto>;
export interface UserSocialGetTokensDto {
    email: string;
    provider?: SocialProvider;
}
export declare const userSocialGetTokensSchema: joi.ObjectSchema<UserSocialGetTokensDto>;
//# sourceMappingURL=social.d.ts.map