/**
 * Run: node --import tsx/esm --test src/services/listingSitemapRows.test.ts
 */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { collectSitemapRows, dedupeSitemapRows, listingSitemapPath, sortSitemapRowsStable, } from './listingSitemapRows.js';
function row(partial) {
    return {
        updatedOn: '2026-06-01T00:00:00.000Z',
        images: [],
        hideAddress: false,
        address: {
            streetNumber: '10',
            streetName: 'Main',
            streetSuffix: 'St',
            city: 'Miami',
            state: 'FL',
            zip: '33101',
        },
        ...partial,
    };
}
function ranked(listing, activeScore, updatedAt = Date.parse(listing.updatedOn || '') || 0) {
    const path = listingSitemapPath(listing);
    if (!path)
        throw new Error(`no path for ${listing.mlsNumber}`);
    return { row: listing, path, activeScore, updatedAt };
}
describe('listing sitemap rows', () => {
    it('builds the same homes slug the property page uses', () => {
        assert.equal(listingSitemapPath(row({
            mlsNumber: 'A1',
            address: {
                streetNumber: '11120',
                streetName: 'Clover Leaf',
                streetSuffix: 'Circle',
                city: 'Boca Raton',
                state: 'FL',
                zip: '33428',
            },
        })), '/homes/11120-clover-leaf-circle-boca-raton-fl-33428');
        assert.equal(listingSitemapPath(row({
            mlsNumber: 'B5',
            address: {
                unitNumber: '#B-5',
                streetNumber: '12335',
                streetDirectionPrefix: 'NW',
                streetName: '10th',
                streetSuffix: 'Drive',
                city: 'Coral Springs',
                state: 'FL',
                zip: '33071',
            },
        })), '/homes/12335-nw-10th-drive-b-5-coral-springs-fl-33071');
    });
    it('does not double suffix/directional already in streetName (SEO-21)', () => {
        assert.equal(listingSitemapPath(row({ mlsNumber: 'DUP1', address: { streetNumber: '1946', streetDirectionPrefix: 'S', streetName: 'Congress Ave', streetSuffix: 'Ave', city: 'Miami', state: 'FL', zip: '33101' } })), '/homes/1946-s-congress-ave-miami-fl-33101');
        assert.equal(listingSitemapPath(row({ mlsNumber: 'DUP2', address: { streetNumber: '513', streetDirectionPrefix: 'N', streetName: '12th N', streetSuffix: 'Street', city: 'Miami', state: 'FL', zip: '33101' } })), '/homes/513-12th-n-street-miami-fl-33101');
        assert.equal(listingSitemapPath(row({ mlsNumber: 'RUN1', address: { streetNumber: '11947', streetName: 'Haga Run', streetSuffix: 'Run', city: 'Boca Raton', state: 'FL', zip: '33428' } })), '/homes/11947-haga-run-boca-raton-fl-33428');
        assert.equal(listingSitemapPath(row({ mlsNumber: 'RUN2', address: { streetNumber: '11947', streetName: 'Haga Run Run', streetSuffix: 'Run', city: 'Boca Raton', state: 'FL', zip: '33428' } })), '/homes/11947-haga-run-boca-raton-fl-33428');
        assert.equal(listingSitemapPath(row({ mlsNumber: 'LANE1', address: { streetNumber: '10125', streetDirectionPrefix: 'SW', streetName: 'Green Ridge', streetSuffix: 'Lane', unitNumber: 'Lane', city: 'Boca Raton', state: 'FL', zip: '33428' } })), '/homes/10125-sw-green-ridge-lane-boca-raton-fl-33428');
        assert.equal(listingSitemapPath(row({ mlsNumber: 'BLVD1', address: { streetNumber: '16385', streetName: 'Biscayne', streetSuffix: 'Blvd', unitNumber: 'Blvd #419', city: 'North Miami Beach', state: 'FL', zip: '33160' } })), '/homes/16385-biscayne-blvd-419-north-miami-beach-fl-33160');
    });
    it('strips scrubbed placeholders so the slug matches the page formatter', () => {
        assert.equal(listingSitemapPath(row({
            mlsNumber: 'SCRUB',
            address: {
                streetNumber: '11120',
                streetDirectionPrefix: '!scrubbed!',
                streetName: 'Clover Leaf',
                streetSuffix: 'Circle',
                city: 'Boca Raton',
                state: 'FL',
                zip: '33428',
            },
        })), '/homes/11120-clover-leaf-circle-boca-raton-fl-33428');
    });
    it('drops a hidden-address listing instead of emitting the redirecting /listing/ URL', () => {
        // /listing/<mls> 308-redirects to /property/<mls>, which is noindex.
        assert.equal(listingSitemapPath(row({
            mlsNumber: 'SECRET',
            hideAddress: true,
            address: {
                streetNumber: '1',
                streetName: 'Hidden',
                streetSuffix: 'St',
                city: 'Miami',
                state: 'FL',
                zip: '33101',
            },
        })), null);
    });
    it('drops a public listing that cannot form an address URL', () => {
        assert.equal(listingSitemapPath(row({
            mlsNumber: 'BARE',
            address: { streetNumber: '1' },
        })), null);
    });
    it('keeps the active listing when two MLS numbers share a slug', () => {
        const address = {
            streetNumber: '50',
            streetName: 'Shared',
            streetSuffix: 'St',
            city: 'Miami',
            state: 'FL',
            zip: '33101',
        };
        const soon = row({
            mlsNumber: 'SOON',
            updatedOn: '2026-09-01T00:00:00.000Z',
            images: ['soon.jpg'],
            address,
        });
        const live = row({
            mlsNumber: 'LIVE',
            updatedOn: '2026-01-01T00:00:00.000Z',
            images: ['live.jpg'],
            address,
        });
        const kept = dedupeSitemapRows([
            ranked(soon, 1, Date.parse(soon.updatedOn || '')),
            ranked(live, 2, Date.parse(live.updatedOn || '')),
        ]);
        assert.equal(kept.length, 1);
        assert.equal(kept[0]?.mlsNumber, 'LIVE');
        assert.deepEqual(kept[0]?.images, ['live.jpg']);
    });
    it('sorts by the stable (path, mlsNumber) key regardless of fetch order', () => {
        const mk = (mlsNumber, streetNumber) => row({
            mlsNumber,
            address: {
                streetNumber,
                streetName: 'Oak',
                streetSuffix: 'St',
                city: 'Miami',
                state: 'FL',
                zip: '33101',
            },
        });
        const forward = [mk('B2', '20'), mk('A1', '10'), mk('C3', '30')];
        const shuffled = [forward[2], forward[0], forward[1]];
        const expected = ['A1', 'B2', 'C3'];
        assert.deepEqual(sortSitemapRowsStable(forward).map((r) => r.mlsNumber), expected);
        assert.deepEqual(sortSitemapRowsStable(shuffled).map((r) => r.mlsNumber), expected);
        // Slicing the sorted list into pages cannot repeat a path.
        const sorted = sortSitemapRowsStable(shuffled);
        const seen = new Set();
        for (let page = 0; page < 3; page++) {
            for (const item of sorted.slice(page * 1, page * 1 + 1)) {
                const path = listingSitemapPath(item);
                assert.ok(path && !seen.has(path));
                seen.add(path);
            }
        }
        assert.equal(seen.size, 3);
    });
    it('walks every result page before packing, so post-filters do not shrink the page', async () => {
        const calls = [];
        const rows = await collectSitemapRows([{ count: 1_000 }], 500, async (_segment, pageNum) => {
            calls.push([0, pageNum]);
            const start = (pageNum - 1) * 500;
            const batch = [];
            for (let i = 0; i < 500; i++) {
                const n = start + i;
                // The old bug: most of a 500-row window was discarded after skip/limit.
                if (n % 5 !== 0)
                    continue;
                const listing = row({
                    mlsNumber: `G${n}`,
                    address: {
                        streetNumber: String(1000 + n),
                        streetName: 'Oak',
                        streetSuffix: 'St',
                        city: 'Miami',
                        state: 'FL',
                        zip: '33101',
                    },
                });
                batch.push(ranked(listing, 2));
            }
            return batch;
        }, 1);
        assert.deepEqual(calls, [
            [0, 1],
            [0, 2],
        ]);
        assert.equal(rows.length, 200);
        assert.equal(rows.slice(0, 500).length, 200);
        assert.equal(new Set(rows.map((item) => item.mlsNumber)).size, rows.length);
    });
    it('packs a filtered inventory into full pages and keeps one slug across pages', async () => {
        const shared = {
            streetNumber: '50',
            streetName: 'Shared',
            streetSuffix: 'St',
            city: 'Miami',
            state: 'FL',
            zip: '33101',
        };
        const rows = await collectSitemapRows([{ count: 1_000 }], 500, async (_segment, pageNum) => {
            const start = (pageNum - 1) * 500;
            const batch = [];
            for (let i = 0; i < 500; i++) {
                const n = start + i;
                const listing = row({
                    mlsNumber: `G${n}`,
                    address: {
                        streetNumber: String(3000 + n),
                        streetName: 'Palm',
                        streetSuffix: 'Ave',
                        city: 'Miami',
                        state: 'FL',
                        zip: '33101',
                    },
                });
                batch.push(ranked(listing, 2));
            }
            if (pageNum === 1) {
                const soon = row({ mlsNumber: 'SOON', updatedOn: '2026-09-01T00:00:00.000Z', images: ['soon.jpg'], address: shared });
                batch[0] = ranked(soon, 1, Date.parse(soon.updatedOn || ''));
            }
            if (pageNum === 2) {
                const live = row({ mlsNumber: 'LIVE', updatedOn: '2026-01-01T00:00:00.000Z', images: ['live.jpg'], address: shared });
                batch[0] = ranked(live, 2, Date.parse(live.updatedOn || ''));
            }
            return batch;
        });
        assert.equal(rows.length, 999);
        assert.equal(rows.filter((item) => item.mlsNumber === 'SOON').length, 0);
        assert.equal(rows.filter((item) => item.mlsNumber === 'LIVE').length, 1);
        assert.deepEqual(rows.find((item) => item.mlsNumber === 'LIVE')?.images, ['live.jpg']);
        const pageSize = 500;
        const pages = Math.ceil(rows.length / pageSize);
        let sum = 0;
        const seen = new Set();
        for (let page = 1; page <= pages; page++) {
            const slice = rows.slice((page - 1) * pageSize, page * pageSize);
            if (page < pages)
                assert.equal(slice.length, pageSize);
            sum += slice.length;
            for (const item of slice) {
                const path = listingSitemapPath(item);
                assert.ok(path);
                assert.equal(seen.has(path), false);
                seen.add(path);
            }
        }
        assert.equal(sum, rows.length);
        assert.equal(seen.size, rows.length);
    });
});
//# sourceMappingURL=listingSitemapRows.test.js.map