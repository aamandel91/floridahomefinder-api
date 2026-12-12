/**
 * Run: node --import tsx/esm --test src/lib/clubMarketStatsScope.test.ts
 */
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { clubMarketStatsScope } from './clubMarketStatsScope.js';
const ring = [
    [-80.1, 26.3],
    [-80.0, 26.3],
    [-80.0, 26.4],
    [-80.1, 26.4],
];
describe('clubMarketStatsScope', () => {
    it('uses only the polygon when a boundary exists', () => {
        const scope = clubMarketStatsScope({
            boundary: [ring],
            repliersFilters: { city: ['Boca Raton'], neighborhood: ['Boca West'] },
        });
        assert.equal(scope?.city, undefined);
        assert.equal(scope?.neighborhood, undefined);
        const parsed = JSON.parse(scope.map);
        assert.deepEqual(parsed[0][0][0], [-80.1, 26.3]);
    });
    it('prefers repliersFilters.map over the display boundary', () => {
        const other = [
            [-80.2, 26.1],
            [-80.1, 26.1],
            [-80.1, 26.2],
            [-80.2, 26.2],
        ];
        const scope = clubMarketStatsScope({
            boundary: [ring],
            repliersFilters: { map: [other] },
        });
        const parsed = JSON.parse(scope.map);
        assert.equal(parsed[0][0][0][0], -80.2);
    });
    it('falls back to named filters when there is no polygon', () => {
        assert.deepEqual(clubMarketStatsScope({
            repliersFilters: { city: ['Boca Raton'], neighborhood: ['  ', 'Boca West'], zip: ['33496'] },
        }), { city: ['Boca Raton'], neighborhood: ['Boca West'], zip: ['33496'] });
    });
    it('returns null when the club has no geography', () => {
        assert.equal(clubMarketStatsScope({ repliersFilters: { city: ['  '] } }), null);
        assert.equal(clubMarketStatsScope({}), null);
    });
});
//# sourceMappingURL=clubMarketStatsScope.test.js.map