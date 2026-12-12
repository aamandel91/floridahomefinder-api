/**
 * Run: node --import tsx/esm --test src/lib/clubMarketFromListings.test.ts
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { computeClubMarket, cumulativeDom } from './clubMarketFromListings.js';
const NOW = new Date('2026-11-20T15:00:00.000Z');
function sold(partial) {
    return {
        mlsNumber: partial.mls ?? partial.closed,
        listPrice: partial.listPrice,
        soldPrice: partial.soldPrice,
        daysOnMarket: partial.daysOnMarket ?? 3,
        details: { sqft: partial.sqft ?? 2000 },
        timestamps: {
            listingEntryDate: partial.listed,
            closedDate: partial.closed,
        },
        standardStatus: 'Closed',
        lastStatus: 'Sld',
    };
}
describe('cumulativeDom', () => {
    it('uses listing entry to closing, not days since the last status change', () => {
        const days = cumulativeDom(sold({
            soldPrice: 1_000_000,
            listPrice: 1_000_000,
            daysOnMarket: 3,
            listed: '2026-08-01T00:00:00.000Z',
            closed: '2026-11-01T00:00:00.000Z',
        }));
        assert.equal(days, 92);
    });
});
describe('computeClubMarket', () => {
    it('uses one inventory for months of supply, median sold, and cumulative DOM', () => {
        const active = Array.from({ length: 12 }, (_, i) => ({
            mlsNumber: `A${i}`,
            listPrice: 1_000_000 + i,
            details: { sqft: 2000 },
            status: 'A',
            standardStatus: 'Active',
            timestamps: { listingEntryDate: '2026-11-01T00:00:00.000Z' },
        }));
        const recent = [
            sold({
                mls: 'S1',
                soldPrice: 100_000,
                listPrice: 80_000,
                listed: '2026-06-01T00:00:00.000Z',
                closed: '2026-09-01T00:00:00.000Z',
            }),
            sold({
                mls: 'S2',
                soldPrice: 200_000,
                listPrice: 200_000,
                listed: '2026-05-01T00:00:00.000Z',
                closed: '2026-08-01T00:00:00.000Z',
            }),
            sold({
                mls: 'S3',
                soldPrice: 900_000,
                listPrice: 1_000_000,
                listed: '2026-04-01T00:00:00.000Z',
                closed: '2026-07-01T00:00:00.000Z',
            }),
        ];
        // 22 more closings in the last year so the pace is 25 / 12.
        const rest = Array.from({ length: 22 }, (_, i) => sold({
            mls: `R${i}`,
            soldPrice: 500_000,
            listPrice: 500_000,
            listed: '2026-03-01T00:00:00.000Z',
            closed: '2026-06-15T00:00:00.000Z',
        }));
        const result = computeClubMarket({
            active,
            sold: [...recent, ...rest],
            now: NOW,
        });
        assert.equal(result.activeCount, 12);
        assert.equal(result.sold12, 25);
        assert.equal(result.moi, 5.8);
        assert.equal(result.medianSold, 500_000);
        assert.notEqual(result.medianSold, Math.round((100_000 + 200_000 + 900_000) / 3));
        assert.ok((result.avgDom ?? 0) > 30);
        assert.equal(result.saleToList != null && result.saleToList > 0, true);
    });
    it('does not let a status-change DOM of 3 days set the average', () => {
        const result = computeClubMarket({
            active: [],
            sold: [
                sold({
                    soldPrice: 700_000,
                    listPrice: 700_000,
                    daysOnMarket: 3,
                    listed: '2026-01-01T00:00:00.000Z',
                    closed: '2026-06-01T00:00:00.000Z',
                }),
            ],
            now: NOW,
        });
        assert.equal(result.avgDom, 151);
    });
});
//# sourceMappingURL=clubMarketFromListings.test.js.map