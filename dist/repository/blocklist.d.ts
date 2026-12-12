import Keyv from 'keyv';
export declare class BlocklistRepository {
    private db;
    constructor(db: Keyv);
    create(jti: string, exp: number): Promise<boolean>;
    isRevoked(jti: string): Promise<boolean>;
    cleanupExpired(): boolean;
}
//# sourceMappingURL=blocklist.d.ts.map