import { FILTER_PAGE_INDEX_GRACE_DAYS, FILTER_PAGE_INDEX_THRESHOLD, } from '../config/seoPolicy.js';
/** D2 + 30-day grace after count dips below threshold. */
export function computeSeoPageIndexState(activeCount, previous, now = new Date()) {
    const lastmod = now.toISOString().slice(0, 10);
    const meets = activeCount >= FILTER_PAGE_INDEX_THRESHOLD;
    if (meets) {
        return {
            indexable: true,
            graceUntil: null,
            activeCount,
            lastmod,
        };
    }
    const prevGrace = previous?.graceUntil ? new Date(previous.graceUntil) : null;
    const prevIndexable = previous?.indexable === true;
    if (prevIndexable) {
        const graceUntil = prevGrace && prevGrace.getTime() > now.getTime()
            ? prevGrace
            : new Date(now.getTime() + FILTER_PAGE_INDEX_GRACE_DAYS * 86_400_000);
        const indexable = graceUntil.getTime() > now.getTime();
        return {
            indexable,
            graceUntil: indexable ? graceUntil.toISOString() : null,
            activeCount,
            lastmod,
        };
    }
    return {
        indexable: false,
        graceUntil: null,
        activeCount,
        lastmod,
    };
}
//# sourceMappingURL=seoPageIndexState.js.map