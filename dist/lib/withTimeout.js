/**
 * Settle with `fallback` if `promise` does not finish within `ms`.
 * A rejected promise also becomes `fallback`. The original promise is not cancelled.
 *
 * Used around Keyv/Mongo cache calls: @keyv/mongo never rejects its connect
 * promise when Mongo is unreachable, so an awaited get/set would stall the
 * request forever and the page would render with no listing count.
 */
/** Long enough for a healthy Mongo round trip, short enough that a stuck client cannot hold a page. */
export const CACHE_IO_TIMEOUT_MS = 8000;
/** After a timeout, skip the same labeled call so later pages don't each wait again. */
const OPEN_MS = 60_000;
const openUntil = new Map();
export function withTimeout(promise, ms, fallback, label) {
    if (label) {
        const until = openUntil.get(label) ?? 0;
        if (until > Date.now()) {
            promise.catch(() => { });
            return Promise.resolve(fallback);
        }
    }
    return new Promise((resolve) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (settled)
                return;
            settled = true;
            if (label) {
                openUntil.set(label, Date.now() + OPEN_MS);
                console.warn(`[timeout] ${label} exceeded ${ms}ms`);
            }
            resolve(fallback);
        }, ms);
        promise.then((value) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            resolve(value);
        }, (err) => {
            if (settled)
                return;
            settled = true;
            clearTimeout(timer);
            const message = err instanceof Error ? err.message : String(err);
            if (label)
                console.warn(`[timeout] ${label} failed: ${message}`);
            resolve(fallback);
        });
    });
}
//# sourceMappingURL=withTimeout.js.map