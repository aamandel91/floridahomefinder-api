import joi from 'joi';
import { ContactContactUsPolsinelloDto } from './overrides/overrides.js';
export type ContactContactUsDto = {
    name: string;
    email: string;
    phone: string;
    message: string;
    clientId?: number;
} | ContactContactUsPolsinelloDto;
export declare const contactContactusSchema: joi.Schema<any>;
/**
 * @openapi
 *  components:
 *     schemas:
 *        ContactScheduleMethod:
 *           type: string
 *           enum: [InPerson, LiveVideo]
 */
export declare enum ContactScheduleMethod {
    InPerson = "InPerson",
    LiveVideo = "LiveVideo"
}
export interface ContactScheduleDto {
    name: string;
    email: string;
    phone: string;
    method: ContactScheduleMethod;
    date: string;
    time: string;
    mlsNumber: string;
    clientId?: number;
}
export interface ContactEstimateScheduleDto {
    name: string;
    email: string;
    phone: string;
    date: string;
    time: string;
    estimateId: string;
    clientId?: number;
}
export declare const contactScheduleSchema: joi.ObjectSchema<ContactScheduleDto>;
export declare const contactScheduleEstimateSchema: joi.ObjectSchema<ContactEstimateScheduleDto>;
export interface ContactRequestInfoDto {
    name: string;
    email: string;
    phone: string;
    message: string;
    mlsNumber: string;
    clientId?: number;
}
export declare const contactRequestInfoSchema: joi.ObjectSchema<ContactRequestInfoDto>;
//# sourceMappingURL=contact.d.ts.map