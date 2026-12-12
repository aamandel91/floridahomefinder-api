import assert from 'node:assert/strict';
import { HOMEOWNER_TAG, buildWhere, countyForZip, lookupHomeowner, normalizeStreetName, ownerNameMatches, } from './homeownerLookup.js';
// ─── Spec constant ─────────────────────────────────────────────
assert.equal(HOMEOWNER_TAG, 'Homeowner (Public Record)');
// ─── countyForZip ──────────────────────────────────────────────
assert.equal(countyForZip('33301'), 'broward'); // Fort Lauderdale
assert.equal(countyForZip('33301-1570'), 'broward'); // ZIP+4
assert.equal(countyForZip('33023'), 'broward'); // Miramar
assert.equal(countyForZip('33064'), 'broward'); // Deerfield Beach
assert.equal(countyForZip('33010'), null); // Hialeah — Miami-Dade, NOT Broward
assert.equal(countyForZip('33032'), null); // Homestead — Miami-Dade
assert.equal(countyForZip('33401'), 'palm_beach'); // West Palm Beach
assert.equal(countyForZip('33487'), 'palm_beach'); // Boca Raton
assert.equal(countyForZip('33501'), null); // Tampa area — unsupported
assert.equal(countyForZip(''), null);
assert.equal(countyForZip(undefined), null);
assert.equal(countyForZip('abc'), null);
// ─── normalizeStreetName ───────────────────────────────────────
assert.equal(normalizeStreetName('Las Olas Blvd'), 'LAS OLAS');
assert.equal(normalizeStreetName('lena'), 'LENA');
// Trailing unit numbers are NOT stripped (forms send unitNumber separately)
assert.equal(normalizeStreetName('Treasure Isle Dr A76'), 'TREASURE ISLE DR A76');
assert.equal(normalizeStreetName('Treasure Isle Dr'), 'TREASURE ISLE');
assert.equal(normalizeStreetName('NW 21st Ave'), 'NW 21ST'); // leading direction kept
assert.equal(normalizeStreetName('Okeechobee Boulevard'), 'OKEECHOBEE BOULEVARD');
assert.equal(normalizeStreetName(''), '');
assert.equal(normalizeStreetName(undefined), '');
// ─── buildWhere ────────────────────────────────────────────────
assert.equal(buildWhere('palm_beach', '2300', 'Lena Ln'), "STREET_NUMBER='2300' AND STREET_NAME LIKE 'LENA%'");
assert.equal(buildWhere('broward', '2317', 'Las Olas'), "SITUS_STREET_NUMBER='2317' AND SITUS_STREET_NAME LIKE 'LAS OLAS%'");
assert.equal(buildWhere('palm_beach', "12'5", 'Main St'), "STREET_NUMBER='12''5' AND STREET_NAME LIKE 'MAIN%'");
assert.equal(buildWhere('broward', '', 'Las Olas'), null);
assert.equal(buildWhere('broward', '2317', ''), null);
// ─── ownerNameMatches — county record formats ──────────────────
// Broward format: "LAST,FIRST M & SPOUSE"
assert.ok(ownerNameMatches('ALBOUCREK,MICHAEL J & STACIE L', 'Michael', 'Alboucrek'));
// PBC format: "LAST FIRST M"
assert.ok(ownerNameMatches('ORELLANA JUAN J', 'Juan', 'Orellana'));
// Co-owner field (PBC OWNER_NAME2)
assert.ok(ownerNameMatches('MAKI JOKELA ESA P', 'Jokela', 'Maki'));
// Case / punctuation insensitive
assert.ok(ownerNameMatches('wade, bill h', 'Bill', 'Wade'));
// Trailing middle initial / suffix allowed
assert.ok(ownerNameMatches('SMITH,JOHN A JR', 'John', 'Smith'));
// Multi-token last name (hyphenated / two-part)
assert.ok(ownerNameMatches('SMITH JONES,MARY', 'Mary', 'Smith Jones'));
// Lead with two first names — first token used
assert.ok(ownerNameMatches('SMITH,MARY A', 'Mary Ann', 'Smith'));
// ─── ownerNameMatches — must NOT match ─────────────────────────
// Trust ownership → no tag
assert.ok(!ownerNameMatches('YODICE JOHN TRUST &', 'John', 'Yodice'));
assert.ok(!ownerNameMatches('SMITH JOHN LIVING TRUST', 'John', 'Smith'));
// LLC / corporate / public body → no tag
assert.ok(!ownerNameMatches('EAST LAKE TREE FARMS INC', 'John', 'Eastlake'));
assert.ok(!ownerNameMatches('PALM BEACH COUNTY', 'Palm', 'Beach'));
assert.ok(!ownerNameMatches('CITY OF FORT LAUDERDALE', 'Fort', 'Lauderdale'));
// Nickname vs legal name → no tag
assert.ok(!ownerNameMatches('WADE,WILLIAM H', 'Bill', 'Wade'));
// Last-name-only partial → no tag
assert.ok(!ownerNameMatches('SMITH,JOHN', 'John', 'Smithson'));
// Different person → no tag
assert.ok(!ownerNameMatches('ALBOUCREK,MICHAEL J', 'Stacie', 'Alboucrek'));
// Empty inputs → no tag
assert.ok(!ownerNameMatches('', 'John', 'Smith'));
assert.ok(!ownerNameMatches('SMITH,JOHN', '', 'Smith'));
assert.ok(!ownerNameMatches('SMITH,JOHN', 'John', ''));
assert.ok(!ownerNameMatches(null, 'John', 'Smith'));
// ─── lookupHomeowner (injected fetch) ──────────────────────────
function feature(attributes) {
    return { attributes };
}
// Unsupported county → null, and fetch is never called
{
    let called = false;
    const result = await lookupHomeowner({ firstName: 'Juan', lastName: 'Orellana', streetNumber: '2300', streetName: 'Lena', zip: '33601' }, async () => { called = true; return {}; });
    assert.equal(result, null);
    assert.equal(called, false);
}
// PBC: match on OWNER_NAME2 (co-owner)
{
    const result = await lookupHomeowner({ firstName: 'Jokela', lastName: 'Maki', streetNumber: '2300', streetName: 'Treasure Isle', zip: '33410' }, async (url) => {
        assert.ok(url.includes('PARCEL_INFO/FeatureServer/4/query'));
        return {
            features: [
                feature({ PARID: '00434129110010760', OWNER_NAME1: 'BOULANGER JULIE L &', OWNER_NAME2: 'MAKI JOKELA ESA P' }),
            ],
        };
    });
    assert.deepEqual(result, {
        county: 'palm_beach',
        folio: '00434129110010760',
        ownerName: 'MAKI JOKELA ESA P',
    });
}
// PBC: no features → null
{
    const result = await lookupHomeowner({ firstName: 'Juan', lastName: 'Orellana', streetNumber: '2300', streetName: 'Lena', zip: '33401' }, async () => ({ features: [] }));
    assert.equal(result, null);
}
// Broward: ZIP+4 client-side filtering — wrong-zip row skipped, right row matched
{
    const result = await lookupHomeowner({ firstName: 'Michael', lastName: 'Alboucrek', streetNumber: '2317', streetName: 'Las Olas Blvd', zip: '33301' }, async (url) => {
        assert.ok(url.includes('QAlertBCPA_Parcel_TaxRoll/FeatureServer/3/query'));
        return {
            features: [
                // Same street name/number in a different zip → filtered out
                feature({ FOLIO: '999', NAME_LINE_1: 'ALBOUCREK,MICHAEL J', SITUS_ZIP_CODE: 33316 }),
                // ZIP+4 style numeric zip, prefix matches 33301
                feature({ FOLIO: '504212120040', NAME_LINE_1: 'ALBOUCREK,MICHAEL J & STACIE L', SITUS_ZIP_CODE: 333011570 }),
            ],
        };
    });
    assert.deepEqual(result, {
        county: 'broward',
        folio: '504212120040',
        ownerName: 'ALBOUCREK,MICHAEL J & STACIE L',
    });
}
// Broward: matching owner but wrong zip only → null
{
    const result = await lookupHomeowner({ firstName: 'Michael', lastName: 'Alboucrek', streetNumber: '2317', streetName: 'Las Olas', zip: '33301' }, async () => ({
        features: [feature({ FOLIO: '999', NAME_LINE_1: 'ALBOUCREK,MICHAEL J', SITUS_ZIP_CODE: 33316 })],
    }));
    assert.equal(result, null);
}
// Broward: trust-owned parcel → no tag even when name tokens appear
{
    const result = await lookupHomeowner({ firstName: 'John', lastName: 'Yodice', streetNumber: '2300', streetName: 'Treasure Isle', zip: '33301' }, async () => ({
        features: [feature({ FOLIO: '555', NAME_LINE_1: 'YODICE,JOHN TRUST', SITUS_ZIP_CODE: 33301 })],
    }));
    assert.equal(result, null);
}
// Malformed response → null (no crash)
{
    const result = await lookupHomeowner({ firstName: 'Juan', lastName: 'Orellana', streetNumber: '2300', streetName: 'Lena', zip: '33401' }, async () => ({ error: { code: 500 } }));
    assert.equal(result, null);
}
console.log('homeownerLookup.test.ts: all assertions passed');
//# sourceMappingURL=homeownerLookup.test.js.map