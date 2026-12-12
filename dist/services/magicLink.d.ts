import type { Logger } from 'pino';
export interface MagicLinkGenerateOpts {
    userId: string;
    purpose: string;
    destinationPath?: string;
    ttlDays?: number;
}
export interface MagicLinkRedeemResult {
    userId: string;
    destinationPath: string | null;
    purpose: string;
}
export default class MagicLinkService {
    private logger;
    constructor(logger: Logger);
    generate(opts: MagicLinkGenerateOpts): Promise<{
        token: string;
        url: string;
        expiresAt: Date;
    }>;
    redeem(token: string): Promise<MagicLinkRedeemResult | null>;
    invalidateAllForUser(userId: string, reason: string): Promise<void>;
}
//# sourceMappingURL=magicLink.d.ts.map