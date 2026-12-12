/**
 * Run: node --import tsx/esm --test src/services/stats.priceSqft.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readMedPriceSqft, readMonthlyMedPriceSqft } from './statsPriceSqft.js';
describe('med-priceSqft', () => {
    it('reads statistics.sqft.medPriceLow', () => {
        assert.equal(readMedPriceSqft({ sqft: { medPriceLow: 354, medPriceHigh: 354 } }), 354);
    });
    it('ignores statistics.priceSqft, which Repliers does not populate for this statistic', () => {
        assert.equal(readMedPriceSqft({ priceSqft: { avg: 525 } }), null);
        assert.equal(readMedPriceSqft(null), null);
        assert.equal(readMedPriceSqft({}), null);
    });
    it('reads the monthly median from statistics.sqft.mth', () => {
        const statistics = {
            sqft: {
                medPriceLow: 354,
                mth: {
                    '2026-09': { medPriceLow: 369, avgPriceLow: 457 },
                },
            },
        };
        assert.equal(readMonthlyMedPriceSqft(statistics, '2026-09'), 369);
        assert.equal(readMonthlyMedPriceSqft(statistics, '2026-08'), null);
    });
});
//# sourceMappingURL=stats.priceSqft.test.js.map