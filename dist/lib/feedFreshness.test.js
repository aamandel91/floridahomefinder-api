import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkFeedFreshness, evaluateFeedStatus } from './feedFreshness.js';
describe('feed freshness', () => {
    const now = new Date('2026-09-22T16:00:00.000Z');
    it('passes when the feed is exactly 12 hours old', () => {
        const result = checkFeedFreshness('2026-09-22T04:00:00.000Z', now);
        assert.equal(result.stale, false);
        assert.equal(result.ageHours, 12);
    });
    it('fails when the feed is older than 12 hours', () => {
        const result = checkFeedFreshness('2026-09-22T03:59:59.000Z', now);
        assert.equal(result.stale, true);
        assert.ok(result.ageHours > 12);
    });
    it('fails closed for an invalid or future timestamp', () => {
        assert.equal(checkFeedFreshness('invalid', now).stale, true);
        assert.equal(checkFeedFreshness('2026-09-22T16:00:01.000Z', now).stale, true);
    });
    it('uses the oldest board timestamp and fails when that feed is stale', () => {
        const fresh = evaluateFeedStatus(['2026-09-22T10:00:00.000Z', '2026-09-22T08:00:00.000Z'], now);
        assert.equal(fresh.stale, false);
        assert.equal('lastUpdated' in fresh && fresh.lastUpdated, '2026-09-22T08:00:00.000Z');
        const stale = evaluateFeedStatus(['2026-09-21T16:00:00.000Z'], now);
        assert.equal(stale.stale, true);
        assert.ok('ageHours' in stale && stale.ageHours > 12);
    });
    it('fails when a configured board omits its own last-updated value', () => {
        const missing = evaluateFeedStatus(['2026-09-22T10:00:00.000Z', undefined], now);
        assert.equal(missing.stale, true);
        assert.equal('lastUpdated' in missing, false);
    });
});
//# sourceMappingURL=feedFreshness.test.js.map