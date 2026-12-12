/** Mongoose-backed keyword queue — stub until KeywordQueue model is wired in admin routes. */
export class KeywordQueueService {
    async list(_filters = {}) {
        return [];
    }
    async addMany(_items) {
        return [];
    }
    async deleteById(_id) {
        return false;
    }
    async processNext(_count, _authorEmail) {
        return { processed: 0, succeeded: 0, failed: 0, results: [] };
    }
}
//# sourceMappingURL=keywordQueue.js.map