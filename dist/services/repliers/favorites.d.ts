import RepliersBase, { ApiRequest, ApiResponse } from './base.js';
export interface RplFavoritesAddDto {
    clientId: number;
    mlsNumber: string;
    boardId?: number;
}
export interface RplFavoritesAddRequest extends RplFavoritesAddDto, ApiRequest {
}
export interface RplFavoritesAddResponse extends ApiResponse {
}
export interface RplFavoritesDeleteResponse extends ApiResponse {
}
export interface RplFavoritesGetResponse extends ApiResponse {
    page: number;
    numPages: number;
    pageSize: number;
    count: number;
    favorites: Array<{
        [key: string]: unknown;
        favoriteId: number;
    }>;
}
export default class RepliersFavorites extends RepliersBase {
    add(params: RplFavoritesAddRequest): Promise<RplFavoritesAddResponse>;
    delete(favoriteId: number): Promise<RplFavoritesDeleteResponse>;
    get(clientId: number): Promise<RplFavoritesGetResponse>;
}
//# sourceMappingURL=favorites.d.ts.map