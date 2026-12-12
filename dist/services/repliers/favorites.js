import RepliersBase from './base.js';
export default class RepliersFavorites extends RepliersBase {
    add(params) {
        return this.request('POST', `/favorites`, {}, params);
    }
    delete(favoriteId) {
        return this.request('DELETE', `/favorites/${favoriteId}`);
    }
    // @scrubbed("favorites")
    get(clientId) {
        return this.request('GET', `/favorites`, {
            clientId
        });
    }
}
//# sourceMappingURL=favorites.js.map