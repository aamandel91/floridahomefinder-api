/**
 * Run: node --import tsx/esm --test src/lib/clubBoundary.exclude.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { filterListingsToClubBoundary, isInsideBoundary, resolveClubExcludeBoundary, } from './clubBoundary.js';
describe('Admirals Cove Moores Landing exclude', () => {
    const exclude = resolveClubExcludeBoundary({ slug: 'admirals-cove' });
    const lenmore = [-80.0776, 26.9027];
    it('treats 1965 Lenmore as inside the cutout', () => {
        assert.ok(exclude);
        assert.equal(isInsideBoundary(lenmore, exclude), true);
    });
    it('drops Lenmore listings that sit in the exclude polygon', () => {
        const listing = {
            map: { latitude: '26.9027', longitude: '-80.0776' },
            address: { neighborhood: 'Admirals Cove' },
        };
        const { listings } = filterListingsToClubBoundary([listing], {
            excludeBoundary: exclude,
        });
        assert.equal(listings.length, 0);
    });
    it('replaces the stale north-pocket cutout saved from the first migration', () => {
        const stale = [
            [
                [-80.0905, 26.9315],
                [-80.085, 26.9315],
                [-80.085, 26.937],
                [-80.0905, 26.937],
                [-80.0905, 26.9315],
            ],
        ];
        const resolved = resolveClubExcludeBoundary({
            slug: 'admirals-cove',
            excludeBoundary: stale,
        });
        assert.equal(isInsideBoundary(lenmore, resolved), true);
    });
});
//# sourceMappingURL=clubBoundary.exclude.test.js.map