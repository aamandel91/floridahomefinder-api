import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildEstimateRange } from './cmaRange.js';
describe('buildEstimateRange', () => {
    it('size-normalizes comps so sqft spread does not inflate the band', () => {
        // Same $300/sqft across different sizes — raw prices span $480k–$720k (±20%)
        // but implied subject values are identical.
        const comps = [
            { soldPrice: 480_000, sqft: 1600, score: 0.9 },
            { soldPrice: 600_000, sqft: 2000, score: 0.95 },
            { soldPrice: 720_000, sqft: 2400, score: 0.85 },
            { soldPrice: 540_000, sqft: 1800, score: 0.88 },
            { soldPrice: 660_000, sqft: 2200, score: 0.87 },
        ];
        const estimate = 600_000;
        const { low, high, halfWidthPct } = buildEstimateRange(estimate, comps, 2000, 80);
        // Floor is ±3% when dispersion is near zero
        assert.equal(halfWidthPct, 0.03);
        assert.equal(low, Math.round(estimate * 0.97));
        assert.equal(high, Math.round(estimate * 1.03));
    });
    it('caps half-width by confidence even when comps are noisy', () => {
        const comps = [
            { soldPrice: 400_000, sqft: 2000, score: 0.9 },
            { soldPrice: 500_000, sqft: 2000, score: 0.85 },
            { soldPrice: 600_000, sqft: 2000, score: 0.8 },
            { soldPrice: 700_000, sqft: 2000, score: 0.75 },
            { soldPrice: 800_000, sqft: 2000, score: 0.7 },
        ];
        const estimate = 600_000;
        // High confidence → ±4% ceiling
        const highConf = buildEstimateRange(estimate, comps, 2000, 95);
        assert.ok(highConf.halfWidthPct <= 0.04 + 1e-9);
        assert.equal(highConf.low, Math.round(estimate * (1 - highConf.halfWidthPct)));
        assert.equal(highConf.high, Math.round(estimate * (1 + highConf.halfWidthPct)));
        // Low confidence → ±12% ceiling (still much tighter than old p10/p90 ±8% floor)
        const lowConf = buildEstimateRange(estimate, comps, 2000, 35);
        assert.ok(lowConf.halfWidthPct <= 0.12 + 1e-9);
        assert.ok(lowConf.halfWidthPct >= 0.03);
    });
    it('uses raw sold prices when subject sqft is missing', () => {
        const comps = [
            { soldPrice: 580_000, score: 0.9 },
            { soldPrice: 600_000, score: 0.9 },
            { soldPrice: 620_000, score: 0.9 },
        ];
        const { low, high, halfWidthPct } = buildEstimateRange(600_000, comps, undefined, 70);
        assert.ok(halfWidthPct >= 0.03);
        assert.ok(low < 600_000);
        assert.ok(high > 600_000);
    });
    it('is always narrower than the legacy ±8% floor for tight comps', () => {
        const comps = [
            { soldPrice: 590_000, sqft: 2000, score: 0.95 },
            { soldPrice: 600_000, sqft: 2000, score: 0.95 },
            { soldPrice: 610_000, sqft: 2000, score: 0.95 },
        ];
        const estimate = 600_000;
        const { low, high } = buildEstimateRange(estimate, comps, 2000, 85);
        // Legacy always forced at least ±8%
        assert.ok(high - low < estimate * 0.16);
        assert.ok(low >= Math.round(estimate * 0.96));
        assert.ok(high <= Math.round(estimate * 1.04));
    });
});
//# sourceMappingURL=cma.range.test.js.map