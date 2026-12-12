/**
 * HTTP regression for /clubs/subdivision/listings boundary-aware filtering.
 *
 * Verifies that when a boundary is supplied the endpoint scopes results to the
 * polygon and ignores raw MLS neighborhood spellings, fixing the community
 * undercount issue.
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, describe, it } from 'node:test';
import express from 'express';
import clubsRouter from './clubs.js';
import { listingsService } from '../services/instances.js';
// A small square around downtown Miami used as the include boundary.
const BOUNDARY = [
    [
        [-80.2, 25.77],
        [-80.18, 25.77],
        [-80.18, 25.79],
        [-80.2, 25.79],
        [-80.2, 25.77],
    ],
];
// A small hole inside the boundary.
const EXCLUDE_BOUNDARY = [
    [
        [-80.195, 25.775],
        [-80.185, 25.775],
        [-80.185, 25.785],
        [-80.195, 25.785],
        [-80.195, 25.775],
    ],
];
function listing(latitude, longitude, mlsNumber) {
    return {
        mlsNumber,
        listPrice: 1_000_000,
        status: 'Active',
        map: { latitude: String(latitude), longitude: String(longitude) },
    };
}
let server;
let url;
const originalSearch = listingsService.search.bind(listingsService);
async function get(path) {
    const response = await fetch(`${url}${path}`);
    const body = (await response.json());
    return { status: response.status, body };
}
describe('GET /clubs/subdivision/listings', () => {
    before(async () => {
        const app = express();
        app.use('/clubs', clubsRouter);
        server = createServer(app);
        await new Promise((resolve) => {
            server.listen(0, '127.0.0.1', () => {
                const address = server.address();
                assert(typeof address === 'object' && address !== null);
                url = `http://127.0.0.1:${address.port}`;
                resolve();
            });
        });
    });
    after(async () => {
        listingsService.search = originalSearch;
        await new Promise((resolve, reject) => {
            server.close((err) => (err ? reject(err) : resolve()));
        });
    });
    it('uses the boundary as the authoritative scope and post-filters by it', async () => {
        const inside = listing(25.78, -80.19, 'INSIDE');
        const outside = listing(25.75, -80.15, 'OUTSIDE');
        listingsService.search = async () => ({
            listings: [inside, outside],
            count: 2,
        });
        const qs = new URLSearchParams({
            boundary: JSON.stringify(BOUNDARY),
            resultsPerPage: '9',
        });
        const { status, body } = await get(`/clubs/subdivision/listings?${qs.toString()}`);
        assert.equal(status, 200);
        const returned = body.listings.map((l) => l.mlsNumber);
        assert.deepEqual(returned, ['INSIDE']);
        assert.equal(body.count, 1);
    });
    it('excludes listings inside the exclude boundary', async () => {
        // Inside the include boundary but outside the exclude boundary.
        const insideInclude = listing(25.78, -80.182, 'INSIDE_INCLUDE');
        // Inside both the include and the exclude boundary.
        const insideExclude = listing(25.78, -80.19, 'INSIDE_EXCLUDE');
        listingsService.search = async () => ({
            listings: [insideInclude, insideExclude],
            count: 2,
        });
        const qs = new URLSearchParams({
            boundary: JSON.stringify(BOUNDARY),
            excludeBoundary: JSON.stringify(EXCLUDE_BOUNDARY),
            resultsPerPage: '9',
        });
        const { status, body } = await get(`/clubs/subdivision/listings?${qs.toString()}`);
        assert.equal(status, 200);
        const returned = body.listings.map((l) => l.mlsNumber);
        assert.deepEqual(returned, ['INSIDE_INCLUDE']);
        assert.equal(body.count, 1);
    });
    it('falls back to neighborhood filters when no boundary is supplied', async () => {
        const neighborhoodListing = listing(25.78, -80.19, 'NBH');
        let capturedParams = null;
        listingsService.search = async (params) => {
            capturedParams = params;
            return { listings: [neighborhoodListing], count: 1 };
        };
        const qs = new URLSearchParams({
            neighborhood: 'Boca West',
            resultsPerPage: '9',
        });
        const { status, body } = await get(`/clubs/subdivision/listings?${qs.toString()}`);
        assert.equal(status, 200);
        assert.equal(body.listings.length, 1);
        assert.equal(body.count, 1);
        assert.deepEqual(capturedParams.neighborhood, ['Boca West']);
        assert.equal(capturedParams.map, undefined);
    });
    it('rejects malformed boundary JSON', async () => {
        const qs = new URLSearchParams({ boundary: 'not-json', resultsPerPage: '9' });
        const { status } = await get(`/clubs/subdivision/listings?${qs.toString()}`);
        assert.equal(status, 400);
    });
    it('deduplicates listings with the same normalized address from different boards', async () => {
        const boardA = listing(25.78, -80.182, 'BOARD_A_MLS');
        boardA.address = {
            streetNumber: '193',
            streetName: 'Spyglass',
            streetSuffix: 'Ct',
            zip: '33410',
        };
        const boardB = listing(25.78, -80.182, 'BOARD_B_MLS');
        boardB.address = {
            streetNumber: '193',
            streetName: 'Spyglass',
            streetSuffix: 'Court',
            zip: '33410',
        };
        const other = listing(25.78, -80.182, 'OTHER_MLS');
        other.address = {
            streetNumber: '360',
            streetName: 'Spyglass',
            streetSuffix: 'Way',
            zip: '33410',
        };
        listingsService.search = async () => ({
            listings: [boardA, boardB, other],
            count: 3,
        });
        const qs = new URLSearchParams({
            neighborhood: 'Admirals Cove',
            resultsPerPage: '9',
        });
        const { status, body } = await get(`/clubs/subdivision/listings?${qs.toString()}`);
        assert.equal(status, 200);
        const returned = body.listings.map((l) => l.mlsNumber);
        assert.deepEqual(returned, ['BOARD_A_MLS', 'OTHER_MLS']);
        assert.equal(body.count, 2);
    });
});
//# sourceMappingURL=clubs.subdivision.test.js.map