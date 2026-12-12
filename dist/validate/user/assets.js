import joi from 'joi';
import { AssetTypesArray } from '../../repository/assets.js';
const assetsTypeSchema = joi
    .string()
    .valid(...AssetTypesArray)
    .required();
const assetsEmailSchema = joi.string().email().required();
export const userAssetsCreateSchema = joi.object().keys({
    id: joi.string().required(),
    type: assetsTypeSchema,
    email: assetsEmailSchema
    // someField: joi.when('type', { is: 'some-type', then: .., otherwise: joi.forbidden() })
});
export const userAssetsGetSchema = joi.object().keys({
    email: assetsEmailSchema,
    type: assetsTypeSchema
});
export const userAssetsRemoveSchema = joi.object().keys({
    id: joi.string().required(),
    email: joi.string().email().required(),
    type: assetsTypeSchema
});
//# sourceMappingURL=assets.js.map