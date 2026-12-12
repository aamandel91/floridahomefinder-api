/**
 * Settle with `fallback` if `promise` does not finish within `ms`.
 * A rejected promise also becomes `fallback`. The original promise is not cancelled.
 *
 * Used around Keyv/Mongo cache calls: @keyv/mongo never rejects its connect
 * promise when Mongo is unreachable, so an awaited get/set would stall the
 * request forever and the page would render with no listing count.
 */
/** Long enough for a healthy Mongo round trip, short enough that a stuck client cannot hold a page. */
export declare const CACHE_IO_TIMEOUT_MS = 8000;
export declare function withTimeout<T>(promise: Promise<T>, ms: number, fallback: T, label?: string): Promise<T>;
//# sourceMappingURL=withTimeout.d.ts.map