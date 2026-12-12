import { ApiError } from '../lib/errors.js';
export default class SearchesService {
    repliers;
    config;
    constructor(repliers, config) {
        this.repliers = repliers;
        this.config = config;
    }
    create(params) {
        return this.repliers.create({
            ...params
        });
    }
    update(params) {
        return this.repliers.update({
            ...params
        });
    }
    async delete(params) {
        const response = await this.getAll({
            clientId: params.clientId
        });
        const isOwned = response.searches.find((search) => search.searchId === params.searchId);
        if (isOwned === undefined) {
            throw new ApiError('You are not owner of that searchId', 400);
        }
        return this.repliers.delete(params.searchId);
    }
    getAll(params) {
        return this.repliers.filter({
            clientId: params.clientId,
            agentId: this.config.repliers.clients.defaultAgentId,
            resultsPerPage: 100
        });
    }
    async getOne(searchId) {
        const result = await this.repliers.get(searchId);
        const { client: _, agentId: __, ...rest } = result;
        return rest;
    }
    getMatches(params) {
        const { searchId, ...query } = params;
        return this.repliers.matches(searchId, query);
    }
}
//# sourceMappingURL=searches.js.map