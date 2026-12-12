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
export declare function getRedisClient(): Redis | null;
/** True when Upstash credentials are configured. */
export declare function redisAvailable(): boolean;
//# sourceMappingURL=redis.d.ts.map