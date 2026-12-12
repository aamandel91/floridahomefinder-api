import dayjs from 'dayjs';
export class BlocklistRepository {
    db;
    constructor(db) {
        this.db = db;
    }
    create(jti, exp) {
        return this.db.set(jti, exp, dayjs.unix(exp).diff());
    }
    async isRevoked(jti) {
        return this.db.has(jti);
    }
    cleanupExpired() {
        return true;
    }
}
//# sourceMappingURL=blocklist.js.map