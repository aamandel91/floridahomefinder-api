import crypto from 'node:crypto';
import config from '../config.js';
export const ENGAGEMENT_TOKEN_TTL_DAYS = 45;
function secret() {
    const value = process.env['LEAD_ENGAGEMENT_SECRET'] || config.unsubscribe.hmac_secret;
    if (!value) {
        throw new Error('LEAD_ENGAGEMENT_SECRET is not set (falls back to UNSUBSCRIBE_HMAC_SECRET / AUTH_AGENTS_SIGNATURE_SALT)');
    }
    return value;
}
function signature(purpose, b64) {
    return crypto
        .createHmac('sha256', secret())
        .update(`${purpose}.${b64}`)
        .digest('base64url');
}
export function signEngagementToken(input) {
    const ttlDays = input.ttlDays ?? ENGAGEMENT_TOKEN_TTL_DAYS;
    const payload = {
        email: input.email.trim().toLowerCase(),
        ...(input.mlsNumber ? { mlsNumber: input.mlsNumber } : {}),
        ...(input.campaign ? { campaign: input.campaign } : {}),
        exp: Math.floor(Date.now() / 1000) + ttlDays * 24 * 60 * 60,
    };
    const b64 = Buffer.from(JSON.stringify(payload)).toString('base64url');
    return `v1.${b64}.${signature(input.purpose, b64)}`;
}
export function verifyEngagementToken(token, purpose) {
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== 'v1')
        return null;
    const [, b64, sig] = parts;
    const expected = signature(purpose, b64);
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b))
        return null;
    try {
        const payload = JSON.parse(Buffer.from(b64, 'base64url').toString('utf8'));
        if (!payload.email || typeof payload.exp !== 'number')
            return null;
        if (payload.exp * 1000 < Date.now())
            return null;
        return payload;
    }
    catch {
        return null;
    }
}
//# sourceMappingURL=emailEngagementToken.js.map