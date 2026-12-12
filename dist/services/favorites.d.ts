import RepliersService from './repliers.js';
import { RplFavoritesAddDto } from './repliers/favorites.js';
export default class FavoritesService {
    private repliers;
    constructor(repliers: RepliersService);
    add(params: RplFavoritesAddDto): Promise<import("./repliers/favorites.js").RplFavoritesAddResponse>;
    get(clientId: number): Promise<import("./repliers/favorites.js").RplFavoritesGetResponse>;
    delete(clientId: number, favoriteId: number): Promise<import("./repliers/favorites.js").RplFavoritesDeleteResponse>;
}
//# sourceMappingURL=favorites.d.ts.map