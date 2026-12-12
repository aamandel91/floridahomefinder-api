/**
 * Redis-backed L1 cache for Repliers listing search results.
 *
 * Layout
 * ──────
 * Key   : "listings:search:<sha256 of params JSON>"
 * Value : JSON-serialised Repliers response
 * TTL   : CACHE_LISTINGS_REDIS_TTL_MS (default 1 h)
 *
 * Falls back to a no-op when Redis is unconfigured — the existing
 * Keyv/MongoDB cache remains the L2.
 */
import crypto from 'node:crypto';
import { getRedisClient } from '../providers/redis.js';
const TTL_S = Math.max(60, Math.floor(parseInt(process.env['CACHE_LISTINGS_REDIS_TTL_MS'] || '3600000') / 1000));
function hashKey(params) {
    const raw = typeof params === 'string' ? params : JSON.stringify(params);
    return 'listings:search:' + crypto.createHash('sha256').update(raw).digest('hex');
}
export async function getFromRedis(params) {
    const redis = getRedisClient();
    if (!redis)
        return undefined;
    try {
        const val = await redis.get(hashKey(params));
        return val ?? undefined;
    }
    catch {
        return undefined;
    }
}
export async function setInRedis(params, value) {
    const redis = getRedisClient();
    if (!redis)
        return;
    try {
        await redis.set(hashKey(params), value, { ex: TTL_S });
    }
    catch {
        // non-fatal — MongoDB L2 will still cache it
    }
}
const SINGLE_PREFIX = 'listings:single:';
const SINGLE_TTL_S = Math.max(60, Math.floor(parseInt(process.env['CACHE_LISTINGS_SINGLE_REDIS_TTL_MS'] || '3600000') / 1000));
function singleRedisKey(cacheKey) {
    return SINGLE_PREFIX + crypto.createHash('sha256').update(cacheKey).digest('hex');
}
export async function getListingSingleFromRedis(cacheKey) {
    const redis = getRedisClient();
    if (!redis)
        return undefined;
    try {
        const val = await redis.get(singleRedisKey(cacheKey));
        return val ?? undefined;
    }
    catch {
        return undefined;
    }
}
export async function setListingSingleInRedis(cacheKey, value) {
    const redis = getRedisClient();
    if (!redis)
        return;
    try {
        await redis.set(singleRedisKey(cacheKey), value, { ex: SINGLE_TTL_S });
    }
    catch {
        // non-fatal
    }
}
/**
 * Delete all keys matching a prefix pattern (e.g. after a sync that may have
 * changed active listings for a city).  Uses SCAN so it's safe on large DBs.
 */
export async function invalidatePattern(pattern) {
    const redis = getRedisClient();
    if (!redis)
        return 0;
    let deleted = 0;
    let cursor = 0;
    try {
        do {
            const [next, keys] = await redis.scan(cursor, { match: pattern, count: 100 });
            cursor = Number(next);
            if (keys.length) {
                await redis.del(...keys);
                deleted += keys.length;
            }
        } while (cursor !== 0);
    }
    catch {
        // non-fatal
    }
    return deleted;
}
//# sourceMappingURL=listingsRedisCache.js.map