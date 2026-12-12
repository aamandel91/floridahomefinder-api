import joi from 'joi';
import { VtourLinks } from '../repository/vtour.js';
import { UserRole } from '../constants.js';
export declare const vtourSlugSchema: joi.ObjectSchema<any>;
export declare const vtourLinksSchema: joi.ArraySchema<any[]>;
export interface VtourCreateDto {
    id: string;
    owner_id: number;
    data: VtourLinks[];
}
export declare const vtourCreateSchema: joi.ObjectSchema<VtourCreateDto>;
export interface VtourRemoveDto {
    user_id: number;
    role: UserRole;
    owner_id: number;
    id: string;
}
export declare const vtourRemoveSchema: joi.ObjectSchema<VtourRemoveDto>;
export interface VtourUpdateDto {
    id: string;
    data: VtourLinks[];
    user_id: number;
    role: UserRole;
    owner_id: number;
}
export declare const vtourUpdateSchema: joi.ObjectSchema<VtourUpdateDto>;
//# sourceMappingURL=vtour.d.ts.map