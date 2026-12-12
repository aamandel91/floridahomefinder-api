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
export declare function getFromRedis<T>(params: unknown): Promise<T | undefined>;
export declare function setInRedis(params: unknown, value: unknown): Promise<void>;
export declare function getListingSingleFromRedis<T>(cacheKey: string): Promise<T | undefined>;
export declare function setListingSingleInRedis(cacheKey: string, value: unknown): Promise<void>;
/**
 * Delete all keys matching a prefix pattern (e.g. after a sync that may have
 * changed active listings for a city).  Uses SCAN so it's safe on large DBs.
 */
export declare function invalidatePattern(pattern: string): Promise<number>;
//# sourceMappingURL=listingsRedisCache.d.ts.map