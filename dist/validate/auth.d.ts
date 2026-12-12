import joi from 'joi';
export declare const userOtpSchema: joi.ObjectSchema<UserOtpDto>;
export declare const userLoginSchema: joi.ObjectSchema<UserLoginDto>;
export interface UserLoginDto {
    email?: string;
    phone?: string;
}
export interface UserOtpDto {
    code: string;
}
export declare const userSignupSchema: joi.ObjectSchema<UserSignupDto>;
export interface UserSignupDto {
    email: string;
    fname: string;
    lname: string;
    phone: string;
    referer?: string;
    utmSource?: string;
    utmMedium?: string;
    utmCampaign?: string;
    utmTerm?: string;
    utmContent?: string;
    landingPage?: string;
}
export declare const authRepliersTokenSchema: joi.ObjectSchema<AuthRepliersTokenDto>;
export interface AuthRepliersTokenDto {
    token: string;
}
export declare const authEmbedSchema: joi.ObjectSchema<AuthEmbedDto>;
export interface AuthEmbedDto {
    context: string;
    signature: string;
}
//# sourceMappingURL=auth.d.ts.map