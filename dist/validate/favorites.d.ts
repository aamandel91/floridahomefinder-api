import joi from 'joi';
import { RplFavoritesAddDto } from '../services/repliers/favorites.js';
export declare const favoritesDeleteSchema: joi.ObjectSchema<FavoritesDeleteDto>;
export interface FavoritesDeleteDto {
    favoriteId: number;
    clientId: number;
}
export declare const favoritesCreateSchema: joi.ObjectSchema<RplFavoritesAddDto>;
//# sourceMappingURL=favorites.d.ts.map