import joi from 'joi';
/**
 * @openapi
 * components:
 *    schemas:
 *       stringArray:
 *          type: array
 *          items:
 *             type: string
 */
export declare const stringArraySchema: joi.ArraySchema<any[]>;
/**
 * @openapi
 * components:
 *    schemas:
 *       ContactEmail:
 *          type: string
 *          maxLength: 70
 *          format: email
 */
export declare const emailSchema: joi.StringSchema<string>;
/**
 * @openapi
 * components:
 *    schemas:
 *       ContactPhone:
 *          type: string
 *          pattern: '^(1)([0-9]{10})$'
 */
export declare const phoneSchema: joi.StringSchema<string>;
/**
 * @openapi
 * components:
 *    schemas:
 *       mlsNumber:
 *          type: string
 *          pattern: '^([a-zA-Z0-9]{1,32})$'
 */
export declare const mlsNumberSchema: joi.StringSchema<string>;
/**
 * @openapi
 * components:
 *    schemas:
 *       ContactName:
 *          type: string
 *          minLength: 1
 *          maxLength: 70
 */
export declare const contactNameSchema: joi.StringSchema<string>;
/**
 * @openapi
 * components:
 *    schemas:
 *       ContactMessage:
 *          type: string
 *          minLength: 10
 *          maxLength: 1024
 */
export declare const contactMessageSchema: joi.StringSchema<string>;
/**
 * @openapi
 * components:
 *    schemas:
 *       password:
 *          type: string
 *          minLength: 8
 *          format: password
 */
export declare const passwordSchema: joi.StringSchema<string>;
/**
 * @openapi
 * components:
 *     schemas:
 *        RplDate:
 *           type: string
 *           format: date
 */
export declare const dateSchema: joi.StringSchema<string>;
/**
 * @openapi
 * components:
 *    schemas:
 *         User:
 *            type: object
 *            properties:
 *               email:
 *                  type: string
 *               sub:
 *                  type: number
 *               iat:
 *                  type: number
 *               exp:
 *                  type: number
 *               iss:
 *                  type: string
 *               jti:
 *                  type: string
 *                  format: uuid
 */
export declare const userSchema: joi.ObjectSchema<any>;
export declare const appStateSchema: joi.ObjectSchema<any>;
/**
 * @openapi
 * components:
 *  schemas:
 *     RplYesNo:
 *        type: string
 *        enum: [Y, N]
 */
export declare const rplYesNoSchema: joi.StringSchema<string>;
/**
 * @openapi
 * components:
 *  schemas:
 *     RplLastStatus:
 *        type: array
 *        items:
 *           type: string
 *           enum: [Sus, Exp, Sld, Ter, Dft, Lsd, Sc, Sce, Lc, Pc, Ext, New]
 */
export declare const rplLastStatus: joi.ArraySchema<any[]>;
/**
 * @openapi
 * components:
 *  schemas:
 *     RplOperator:
 *        type: string
 *        description: >
 *          Global AND/OR between different parameters, or per-field
 *          `and:<field>` / `or:<field>` for contains:/notContains: lists.
 *        example: and:raw.InteriorFeatures
 */
export declare const rplOperatorValueSchema: joi.StringSchema<string>;
/** One or more operators (several feature groups may each need and:<field>). */
export declare const rplOperatorSchema: joi.AlternativesSchema<any>;
/**
 * @openapi
 * components:
 *  schemas:
 *     RplSortBy:
 *        type: string
 *        enum: [createdOnDesc, updatedOnDesc, createdOnAsc, distanceAsc, distanceDesc, updatedOnAsc, soldDateAsc, soldDateDesc, soldPriceAsc, soldPriceDesc, sqftAsc, sqftDesc, listPriceAsc, listPriceDesc, bedsAsc, bedsDesc, bathsDesc, bathsAsc, yearBuiltDesc, yearBuiltAsc, random]
 */
export declare const rplSortBySchema: joi.StringSchema<string>;
/**
 * @openapi
 * components:
 *  schemas:
 *     RplStatistics:
 *        type: array
 *        items:
 *           type: string
 *           enum: [avg-daysOnMarket, sum-daysOnMarket, min-daysOnMarket, max-daysOnMarket, avg-listPrice, sum-listPrice, min-listPrice, max-listPrice, avg-soldPrice, sum-soldPrice, min-soldPrice, max-soldPrice, cnt-new, cnt-closed, med-listPrice, med-soldPrice, med-daysOnMarket, sd-listPrice, sd-soldPrice, sd-daysOnMarket,avg-priceSqft, grp-mth, grp-yr]
 */
export declare const rplStandardStatusSchema: joi.ArraySchema<any[]>;
export declare const rplStatisticsSchema: joi.StringSchema<string>;
/**
 * @openapi
 * components:
 *  schemas:
 *     RplStatus:
 *        type: array
 *        items:
 *           type: string
 *           enum: [A, U]
 */
export declare const rplStatusSchema: joi.ArraySchema<any[]>;
/**
 * @openapi
 * components:
 *  schemas:
 *     RplType:
 *        type: array
 *        items:
 *           $ref: '#/components/schemas/RplTypeEnum'
 */
export declare const rplTypeSchema: joi.ArraySchema<any[]>;
/**
 * @openapi
 * components:
 *  schemas:
 *     RplTypeEnum:
 *        type: string
 *        enum: [sale, lease]
 */
export declare const rplTypeSingleSchema: joi.Root;
/**
 * @openapi
 * components:
 *  schemas:
 *     RplClass:
 *        type: array
 *        items:
 *           type: string
 *           enum: [condo, residential, commercial]
 */
export declare const rplClassSchema: joi.ArraySchema<any[]>;
export declare const csvFieldValidator: (validValues: string[]) => joi.StringSchema<string>;
//# sourceMappingURL=common.d.ts.map