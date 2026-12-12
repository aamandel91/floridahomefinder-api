import crypto from 'node:crypto';
import { ApiKeyModel } from '../models/ApiKey.js';
/**
 * MCP API keys.
 *
 * Format: `fc_live_<48 hex chars>` (24 random bytes).
 * Only the SHA-256 digest is stored — a leaked database dump does not
 * compromise active keys. The first 12 chars are kept as a display prefix.
 */
export const API_KEY_ENV_VAR = 'MCP_API_KEY';
export function hashApiKey(plaintext) {
    return crypto.createHash('sha256').update(plaintext.trim()).digest('hex');
}
export function generateApiKey() {
    const plaintext = `fc_live_${crypto.randomBytes(24).toString('hex')}`;
    return {
        plaintext,
        keyHash: hashApiKey(plaintext),
        prefix: plaintext.slice(0, 12),
    };
}
export async function createApiKey(name, scopes = ['read', 'write'], createdBy) {
    const { plaintext, keyHash, prefix } = generateApiKey();
    const doc = await ApiKeyModel.create({ name, keyHash, prefix, scopes, createdBy });
    return { doc, plaintext };
}
/**
 * Returns the key document when the plaintext key is valid and active,
 * otherwise null. Updates lastUsedAt fire-and-forget.
 */
export async function verifyApiKey(plaintext) {
    if (!plaintext || typeof plaintext !== 'string')
        return null;
    const trimmed = plaintext.trim();
    if (!trimmed.startsWith('fc_live_'))
        return null;
    const doc = await ApiKeyModel.findOne({ keyHash: hashApiKey(trimmed), revokedAt: null });
    if (!doc)
        return null;
    ApiKeyModel.updateOne({ _id: doc._id }, { lastUsedAt: new Date() }).exec().catch(() => { });
    return doc;
}
export function extractBearerToken(header) {
    if (!header)
        return null;
    const match = /^Bearer\s+(.+)$/i.exec(header.trim());
    return match?.[1]?.trim() ?? null;
}
//# sourceMappingURL=apiKeys.js.map