import joi from 'joi';
import { RplEstimateAddDto } from '../services/repliers/estimate.js';
export declare const estimateBaseSchema: joi.ObjectSchema<any>;
export declare const estimateAddSchema: joi.ObjectSchema<RplEstimateAddDto>;
export interface RplEstimatePatchDto extends Omit<RplEstimateAddDto, 'boardId'> {
    estimateId: number;
    clientId: number;
}
export declare const estimatePatchSchema: joi.ObjectSchema<RplEstimatePatchDto>;
export interface EstimateGetByEstimateId {
    estimateId: number;
    clientId?: number;
}
export interface EstimateGetByUlid {
    ulid: string;
    clientId?: number;
}
export type EstimateGetDto = EstimateGetByEstimateId | EstimateGetByUlid;
export declare const estimateGetSchema: joi.ObjectSchema<EstimateGetDto>;
export interface EstimatePropertyDetailsDto {
    city: string;
    streetName: string;
    streetNumber: string;
    zip: string;
    unitNumber: string;
    streetSuffix: string;
    streetDirection: string;
    clientId: number;
}
export declare const estimatePropertyDetailsSchema: joi.ObjectSchema<EstimatePropertyDetailsDto>;
export interface EstimatesByClientIdGetDto {
    clientId: number;
}
export declare const estimatesByClientIdGetSchema: joi.ObjectSchema<EstimatesByClientIdGetDto>;
export interface DeleteEstimateDto {
    estimateId: number;
}
export declare const deleteEstimateSchema: joi.ObjectSchema<DeleteEstimateDto>;
//# sourceMappingURL=estimate.d.ts.map