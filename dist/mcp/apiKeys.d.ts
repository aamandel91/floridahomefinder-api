import { type IApiKey, type ApiKeyScope } from '../models/ApiKey.js';
/**
 * MCP API keys.
 *
 * Format: `fc_live_<48 hex chars>` (24 random bytes).
 * Only the SHA-256 digest is stored — a leaked database dump does not
 * compromise active keys. The first 12 chars are kept as a display prefix.
 */
export declare const API_KEY_ENV_VAR = "MCP_API_KEY";
export declare function hashApiKey(plaintext: string): string;
export declare function generateApiKey(): {
    plaintext: string;
    keyHash: string;
    prefix: string;
};
export declare function createApiKey(name: string, scopes?: ApiKeyScope[], createdBy?: string): Promise<{
    doc: IApiKey;
    plaintext: string;
}>;
/**
 * Returns the key document when the plaintext key is valid and active,
 * otherwise null. Updates lastUsedAt fire-and-forget.
 */
export declare function verifyApiKey(plaintext: string | undefined | null): Promise<IApiKey | null>;
export declare function extractBearerToken(header: string | undefined): string | null;
//# sourceMappingURL=apiKeys.d.ts.map