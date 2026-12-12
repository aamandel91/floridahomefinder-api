import joi from 'joi';
import { mlsNumberSchema } from './common.js';
export const favoritesDeleteSchema = joi.object().keys({
    favoriteId: joi.number().positive().required(),
    clientId: joi.number()
});
export const favoritesCreateSchema = joi.object().keys({
    boardId: joi.number().positive(),
    clientId: joi.number().positive().required(),
    mlsNumber: mlsNumberSchema.required()
});
//# sourceMappingURL=favorites.js.map