export const FEED_MAX_AGE_HOURS = 12;
/**
 * The feed's own timestamp is each board's newest listing `timestamps.idxUpdated`
 * — the same value MLS "Data last updated" disclosures render. A missing board
 * stamp fails closed. When several boards are configured, the oldest stamp is
 * the one that must still be inside the refresh window.
 */
export function selectFeedLastUpdated(stamps) {
    if (stamps.length === 0)
        return null;
    const valid = [];
    for (const stamp of stamps) {
        if (typeof stamp !== 'string' || !Number.isFinite(new Date(stamp).getTime())) {
            return null;
        }
        valid.push(stamp);
    }
    return valid.reduce((oldest, stamp) => new Date(stamp).getTime() < new Date(oldest).getTime() ? stamp : oldest);
}
export function evaluateFeedStatus(stamps, now = new Date()) {
    const lastUpdated = selectFeedLastUpdated(stamps);
    if (!lastUpdated) {
        return {
            stale: true,
            maxAgeHours: FEED_MAX_AGE_HOURS,
            message: 'MLS feed did not provide a last-updated value',
        };
    }
    return checkFeedFreshness(lastUpdated, now);
}
export function checkFeedFreshness(lastUpdated, now = new Date(), maxAgeHours = FEED_MAX_AGE_HOURS) {
    const updatedAt = new Date(lastUpdated);
    const ageMs = now.getTime() - updatedAt.getTime();
    const ageHours = ageMs / 3_600_000;
    const stale = !Number.isFinite(updatedAt.getTime()) ||
        ageHours < 0 ||
        ageHours > maxAgeHours;
    return {
        lastUpdated,
        ageHours: Number.isFinite(ageHours) ? ageHours : Number.POSITIVE_INFINITY,
        stale,
        maxAgeHours,
    };
}
//# sourceMappingURL=feedFreshness.js.map