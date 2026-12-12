import joi from 'joi';
import { AssetType } from '../../repository/assets.js';
export declare const userAssetsCreateSchema: joi.ObjectSchema<UserAssetsCreateDto>;
export interface UserAssetsCreateDto {
    id: string;
    type: AssetType;
    email: string;
    [key: string]: unknown;
}
export declare const userAssetsGetSchema: joi.ObjectSchema<UserAssetsGetDto>;
export interface UserAssetsGetDto {
    email: string;
    type: AssetType;
}
export declare const userAssetsRemoveSchema: joi.ObjectSchema<UserAssetsRemoveDto>;
export interface UserAssetsRemoveDto {
    id: string;
    email: string;
    type: AssetType;
}
//# sourceMappingURL=assets.d.ts.map