import joi from 'joi';
import { RepliersSearchesFilterDto, RplMatchesFilterDto, RplSearchesCreateDto, RplSearchesUpdateDto } from '../services/repliers/searches.js';
/**
 * @openapi
 * components:
 *    schemas:
 *       RplSavedSearch:
 *          type: object
 *          properties:
 *             streetNumber:
 *                type: array
 *                items:
 *                   type: string
 *             streetNames:
 *                type: array
 *                items:
 *                   type: string
 *             minBeds:
 *                type: number
 *                format: int32
 *                minimum: 0
 *             maxBeds:
 *                type: number
 *                format: int32
 *                minimum: 0
 *             maxMaintenanceFee:
 *                type: number
 *                format: int32
 *                minimum: 0
 *                description: >
 *                  Repliers filters listings where fee ≤ this value.
 *                  0 means "fee IS NULL or = 0" (no stated HOA); positive
 *                  values exclude null-fee listings.
 *             minBaths:
 *                type: number
 *                format: int32
 *                minimum: 0
 *             maxBaths:
 *                type: number
 *                format: int32
 *                minimum: 0
 *             areas:
 *                type: array
 *                items:
 *                   type: string
 *             cities:
 *                type: array
 *                items:
 *                   type: string
 *             neighborhoods:
 *                type: array
 *                items:
 *                   type: string
 *             notificationFrequency:
 *                type: string
 *                enum: [instant, daily, weekly, monthly]
 *             maxPrice:
 *                type: number
 *                format: int32
 *                minimum: 0
 *             minPrice:
 *                type: number
 *                format: int32
 *                minimum: 0
 *             propertyTypes:
 *                type: array
 *                items:
 *                   type: string
 *             styles:
 *                type: array
 *                items:
 *                   type: string
 *             map:
 *                type: string
 *                format: json
 *             status:
 *                type: boolean
 *             type:
 *                $ref: '#/components/schemas/RplType'
 *             class:
 *                $ref: '#/components/schemas/RplClass'
 *             minGarageSpaces:
 *                type: number
 *                format: int32
 *                minimum: 0
 *             minKitchens:
 *                type: number
 *                format: int32
 *                minimum: 0
 *             minParkingSpaces:
 *                type: number
 *                format: int32
 *                minimum: 0
 *             basement:
 *                type: array
 *                items:
 *                   type: string
 *             soldNotifications:
 *                type: boolean
 *             priceChangeNotifications:
 *                type: boolean
 *             sewer:
 *                type: array
 *                items:
 *                   type: string
 *             heating:
 *                type: array
 *                items:
 *                   type: string
 *             swimmingPool:
 *                type: array
 *                items:
 *                   type: string
 *             waterSource:
 *                type: array
 *                items:
 *                   type: string
 *          required: [type, class]
 */
export declare const searchesCreateSchema: joi.ObjectSchema<RplSearchesCreateDto>;
export declare const searchesUpdateSchema: joi.ObjectSchema<RplSearchesUpdateDto>;
export declare const searchsFilterSchema: joi.ObjectSchema<RepliersSearchesFilterDto>;
export declare const searchesDeleteSchema: joi.ObjectSchema<{
    searchId: number;
    clientId: number;
}>;
export declare const searchesGetSchema: joi.ObjectSchema<{
    searchId: number;
}>;
export declare const searchesMatchesSchema: joi.ObjectSchema<RplMatchesFilterDto>;
//# sourceMappingURL=searches.d.ts.map