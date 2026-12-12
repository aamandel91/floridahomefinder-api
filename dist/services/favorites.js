import { ApiError } from '../lib/errors.js';
export default class FavoritesService {
    repliers;
    constructor(repliers) {
        this.repliers = repliers;
    }
    add(params) {
        return this.repliers.favorites.add({
            ...params
        });
    }
    get(clientId) {
        return this.repliers.favorites.get(clientId);
    }
    async delete(clientId, favoriteId) {
        const response = await this.get(clientId);
        const isOwned = response.favorites.find((fav) => fav.favoriteId === favoriteId);
        if (isOwned === undefined) {
            throw new ApiError('You are not owner of that favoriteId', 400);
        }
        return this.repliers.favorites.delete(favoriteId);
    }
}
//# sourceMappingURL=favorites.js.map