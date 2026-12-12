import joi from 'joi';
export interface ContactContactUsPolsinelloDto {
    name: string;
    email: string;
    message: string;
    phone?: string;
    clientId?: number;
}
export declare const contactContactusSchema: joi.ObjectSchema<ContactContactUsPolsinelloDto>;
//# sourceMappingURL=polsinello.d.ts.map