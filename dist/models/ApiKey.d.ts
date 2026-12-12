import { Document, Model } from 'mongoose';
export type ApiKeyScope = 'read' | 'write';
export declare const API_KEY_SCOPES: ApiKeyScope[];
export interface IApiKey extends Document {
    /** Human label, e.g. "claude-desktop-pavel" */
    name: string;
    /** SHA-256 hex digest of the plaintext key. Plaintext is never stored. */
    keyHash: string;
    /** First 12 chars of the plaintext key, for identification in lists. */
    prefix: string;
    scopes: ApiKeyScope[];
    createdBy?: string;
    lastUsedAt?: Date;
    revokedAt?: Date | null;
    createdAt: Date;
    updatedAt: Date;
}
export declare const ApiKeyModel: Model<IApiKey>;
//# sourceMappingURL=ApiKey.d.ts.map