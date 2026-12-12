/**
 * Upstash Redis client (HTTP REST — no persistent connection, works on Render).
 *
 * Requires env vars:
 *   UPSTASH_REDIS_REST_URL   – e.g. https://xxx.upstash.io
 *   UPSTASH_REDIS_REST_TOKEN – your REST token
 *
 * Falls back to a no-op shim when env vars are absent so the server starts
 * normally without Redis configured.
 */
import { Redis } from '@upstash/redis';
let _client = null;
export function getRedisClient() {
    const url = process.env['UPSTASH_REDIS_REST_URL'];
    const token = process.env['UPSTASH_REDIS_REST_TOKEN'];
    if (!url || !token)
        return null;
    if (!_client) {
        _client = new Redis({ url, token });
    }
    return _client;
}
/** True when Upstash credentials are configured. */
export function redisAvailable() {
    return Boolean(process.env['UPSTASH_REDIS_REST_URL'] &&
        process.env['UPSTASH_REDIS_REST_TOKEN']);
}
//# sourceMappingURL=redis.js.map