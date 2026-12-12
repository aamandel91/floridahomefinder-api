import { ApiError } from '../lib/errors.js';
export default class VtourService {
    repo;
    constructor(repo) {
        this.repo = repo;
    }
    async create(params) {
        const result = await this.repo.create(params);
        if (result.length <= 0) {
            throw new ApiError('Vtour with provided slug already exist', 409);
        }
        return result;
    }
    update(params) {
        const { id, data } = params;
        return this.repo.update(id, {
            data
        });
    }
    remove(id) {
        return this.repo.remove(id);
    }
    getOne(id) {
        return this.repo.getOne(id);
    }
}
//# sourceMappingURL=vtour.js.map